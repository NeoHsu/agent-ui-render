import { serveForm } from "../shared/bot-stdio.ts";
import { createForm } from "./form.ts";

await serveForm(createForm);
