use std::{io::Cursor, num::NonZeroUsize};

use agent_ui_render_core::{
    normalize_report,
    render::{ImageOptions, render_png},
};
use serde_json::json;

#[test]
fn rendered_pixels_on_both_sides_of_the_same_axis() {
    let input = json!({"version":1,"t":"Sales change","d":[["d",[["k","s"],["value","n"]],[["b",-5],["a",35],["c",0]]]],"v":[["b",0,0,[1]]]});
    let report = normalize_report(&input).unwrap().input;
    let options = ImageOptions {
        width: 400,
        dark: true,
    };
    let bytes = render_png(&report, NonZeroUsize::MIN, options).unwrap();
    let mut reader = png::Decoder::new(Cursor::new(bytes)).read_info().unwrap();
    let mut pixels = vec![0; reader.output_buffer_size().unwrap()];
    let info = reader.next_frame(&mut pixels).unwrap();
    assert_eq!((info.width, info.height), (400, 181));
    let rgb = |x: usize, y: usize| &pixels[(y * 400 + x) * 3..][..3];
    // -5..35 places zero at x=132; zero row has no bar.
    let paper = rgb(0, 0);
    assert_ne!(rgb(132, 120), paper);
    assert_eq!(rgb(120, 89), paper);
    assert_eq!(rgb(160, 89), [67, 216, 196]);
    assert_eq!(rgb(120, 120), paper);
    assert_eq!(rgb(160, 120), paper);
    assert_eq!(rgb(120, 151), [255, 134, 116]);
    assert_eq!(rgb(160, 151), paper);
}
