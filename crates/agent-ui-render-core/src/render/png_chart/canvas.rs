use std::sync::OnceLock;

use swash::{
    FontRef,
    scale::{Render, ScaleContext, Source},
    zeno::{Command, Mask, PathBuilder, Stroke, Transform},
};

use super::{Chart, ImageOptions};

type Color = [u8; 3];
struct Colors {
    paper: Color,
    ink: Color,
    muted: Color,
    grid: Color,
    positive: Color,
    negative: Color,
}
const LIGHT: Colors = Colors {
    paper: [249, 251, 254],
    ink: [19, 35, 54],
    muted: [70, 89, 111],
    grid: [218, 227, 236],
    positive: [0, 119, 115],
    negative: [183, 53, 42],
};
const DARK: Colors = Colors {
    paper: [19, 29, 44],
    ink: [246, 249, 254],
    muted: [175, 191, 212],
    grid: [49, 65, 84],
    positive: [67, 216, 196],
    negative: [255, 134, 116],
};

impl Chart {
    pub fn draw(&self, options: ImageOptions) -> Result<Vec<u8>, &'static str> {
        if !(320..=1024).contains(&options.width) {
            return Err("PNG width must be 320–1024");
        }
        // Never resolve model-provided font paths, fetch fonts, or silently emit tofu.
        static FONTS: OnceLock<fontdb::Database> = OnceLock::new();
        let db = FONTS.get_or_init(|| {
            let mut db = fontdb::Database::new();
            db.load_system_fonts();
            db
        });
        let mut required = format!("{} · {} {}…", self.title, self.measure, self.note());
        for point in &self.points {
            required.push_str(&point.tick);
            required.push_str(&point.name);
        }
        let families = [
            "Inter",
            "Arial",
            "DejaVu Sans",
            "Liberation Sans",
            "Noto Sans",
            "Noto Sans CJK TC",
            "Noto Sans TC",
            "PingFang TC",
            "Microsoft JhengHei",
            "Heiti TC",
            "Noto Sans CJK SC",
            "Noto Sans CJK JP",
            "WenQuanYi Zen Hei",
        ];
        for family in families {
            let Some(id) = db.query(&fontdb::Query {
                families: &[fontdb::Family::Name(family)],
                weight: fontdb::Weight(500),
                ..Default::default()
            }) else {
                continue;
            };
            let result = db.with_face_data(id, |data, index| {
                let font = FontRef::from_index(data, index as usize)?;
                let map = font.charmap();
                if required
                    .chars()
                    .any(|c| !c.is_whitespace() && map.map(c) == 0)
                {
                    return None;
                }
                Some(self.paint(options, font))
            });
            if let Some(Some(result)) = result {
                return result;
            }
        }
        Err("No supported system font covers the chart; install DejaVu Sans or Noto Sans CJK TC")
    }

    fn paint(&self, options: ImageOptions, font: FontRef<'_>) -> Result<Vec<u8>, &'static str> {
        let logical_height = if self.line {
            266
        } else {
            88 + 31 * self.points.len()
        };
        let colors = if options.dark { DARK } else { LIGHT };
        let width = options.width as usize;
        let height = (width * logical_height).div_ceil(400);
        let mut canvas = Canvas {
            font,
            scale: width as f32 / 400.,
            width,
            pixels: colors.paper.repeat(width * height),
            context: ScaleContext::new(),
        };
        canvas.text(&self.title, (18., 32.), 19., 364., 0., colors.ink);
        canvas.text(&self.measure, (18., 57.), 14., 235., 0., colors.muted);
        canvas.text(&self.note(), (382., 57.), 13., 134., 1., colors.muted);
        if self.line {
            canvas.trend(self, &colors)?;
        } else {
            canvas.rank(self, &colors)?;
        }
        let mut png = Vec::new();
        let mut encoder = png::Encoder::new(&mut png, width as u32, height as u32);
        encoder.set_color(png::ColorType::Rgb);
        encoder.set_compression(png::Compression::Fast);
        encoder
            .write_header()
            .and_then(|mut w| w.write_image_data(&canvas.pixels))
            .map_err(|_| "PNG encoding failed")?;
        Ok(png)
    }
}

struct Canvas<'a> {
    font: FontRef<'a>,
    context: ScaleContext,
    scale: f32,
    width: usize,
    pixels: Vec<u8>,
}

impl Canvas<'_> {
    fn blend(&mut self, origin: (i32, i32), width: u32, alpha: &[u8], color: Color) {
        if width == 0 {
            return;
        }
        for (y, row) in alpha.chunks_exact(width as usize).enumerate() {
            let y = origin.1 + y as i32;
            if y < 0 {
                continue;
            }
            for (x, &a) in row.iter().enumerate() {
                let x = origin.0 + x as i32;
                if a == 0 || x < 0 || x as usize >= self.width {
                    continue;
                }
                let offset = 3 * (y as usize * self.width + x as usize);
                if let Some(pixel) = self.pixels.get_mut(offset..offset + 3) {
                    for (dst, src) in pixel.iter_mut().zip(color) {
                        *dst = ((u16::from(src) * u16::from(a)
                            + u16::from(*dst) * u16::from(255 - a))
                            / 255) as u8;
                    }
                }
            }
        }
    }

    fn path(&mut self, path: &[Command], stroke: f32, color: Color) {
        let mut mask = Mask::new(path);
        mask.transform(Some(Transform::scale(self.scale, self.scale)));
        if stroke > 0. {
            mask.style(Stroke::new(stroke));
        }
        let (bytes, bounds) = mask.render();
        self.blend((bounds.left, bounds.top), bounds.width, &bytes, color);
    }

    // Fit by glyph advances, not UTF-8 length. Never abbreviate numeric amounts.
    fn text(
        &mut self,
        text: &str,
        at: (f32, f32),
        size: f32,
        max: f32,
        anchor: f32,
        color: Color,
    ) -> bool {
        let size = size * self.scale;
        let map = self.font.charmap();
        let metrics = self.font.glyph_metrics(&[]).scale(size);
        let mut ids: Vec<_> = text.chars().map(|c| map.map(c)).collect();
        let mut width: f32 = ids.iter().map(|&i| metrics.advance_width(i)).sum();
        let fits = width <= max * self.scale;
        if !fits {
            let dots = map.map('…');
            width += metrics.advance_width(dots);
            while width > max * self.scale {
                let Some(id) = ids.pop() else {
                    break;
                };
                width -= metrics.advance_width(id);
            }
            ids.push(dots);
        }
        let mut x = at.0 * self.scale - anchor * width;
        for id in ids {
            let mut scaler = self.context.builder(self.font).size(size).build();
            if let Some(img) = Render::new(&[Source::Outline]).render(&mut scaler, id) {
                let p = img.placement;
                self.blend(
                    (
                        x.round() as i32 + p.left,
                        (at.1 * self.scale).round() as i32 - p.top,
                    ),
                    p.width,
                    &img.data,
                    color,
                );
            }
            x += metrics.advance_width(id);
        }
        fits
    }

    fn trend(&mut self, chart: &Chart, c: &Colors) -> Result<(), &'static str> {
        let dense = chart.points.len() > 3;
        let left = if dense { 112. } else { 64. };
        let xy = |p: &super::Point| (left + (336. - left) * p.position, 214. - p.fraction * 110.);
        let mut guide = Vec::new();
        for y in [104., 159., 214.] {
            guide
                .move_to((if dense { 104. } else { 18. }, y))
                .line_to((382., y));
        }
        self.path(&guide, 1., c.grid);
        let mut line = Vec::new();
        let mut dots = Vec::new();
        let last = chart.points.len() - 1;
        if dense {
            // Sparse labels alone would hide the magnitude of an interior spike.
            for level in [0., 1.] {
                if let Some(p) = chart.points.iter().find(|p| p.fraction == level)
                    && !self.text(&p.tick, (96., xy(p).1 + 5.), 13., 92., 1., c.muted)
                {
                    return Err("Chart amount too wide");
                }
            }
        }
        for (i, p) in chart.points.iter().enumerate() {
            let (x, y) = xy(p);
            if i == 0 {
                line.move_to((x, y));
            } else {
                line.line_to((x, y));
            }
            let labeled = last <= 2 || i == 0 || i == last;
            dots.add_circle((x, y), if labeled { 5. } else { 2.8 });
            if labeled {
                // Allow for an ascending segment under either half of a label.
                let baseline = if dense {
                    88.
                } else {
                    let rise = chart.points[i.saturating_sub(1)..=(i + 1).min(last)]
                        .iter()
                        .map(|other| other.fraction - p.fraction)
                        .fold(0., f32::max);
                    y - (4. + rise * 24. * last as f32).max(14.)
                };
                if !self.text(&p.tick, (x, baseline), 16., 116., 0.5, c.ink) {
                    return Err("Chart amount too wide");
                }
                self.text(&p.name, (x, 247.), 14., 116., 0.5, c.muted);
            }
        }
        if last > 0 {
            self.path(&line, 3., c.positive);
        }
        self.path(&dots, 0., c.positive);
        Ok(())
    }

    fn rank(&mut self, chart: &Chart, c: &Colors) -> Result<(), &'static str> {
        let x = |p: f32| 111. + 169. * p;
        let zero = x(chart.zero);
        let mut axis = Vec::new();
        axis.move_to((zero, 73.))
            .line_to((zero, 75. + chart.points.len() as f32 * 31.));
        self.path(&axis, 1., c.muted);
        for (i, p) in chart.points.iter().enumerate() {
            let y = 89. + 31. * i as f32;
            let end = x(p.fraction);
            let color = if end < zero { c.negative } else { c.positive };
            let mut bar = Vec::new();
            let length = (end - zero).abs();
            if length > 0. {
                let r = (length / 2.).min(3.);
                bar.add_round_rect((end.min(zero), y - 8.), length, 16., r, r);
                self.path(&bar, 0., color);
            }
            self.text(&p.name, (18., y + 5.), 15., 86., 0., c.ink);
            let size = if p.tick.len() > 10 { 13. } else { 15. };
            if !self.text(&p.tick, (382., y + 5.), size, 96., 1., color) {
                return Err("Chart amount too wide");
            }
        }
        Ok(())
    }
}
