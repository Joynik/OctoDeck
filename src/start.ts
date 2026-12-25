import { diagnostic } from "./diagnostics";
import { mount } from "./main";

window.addEventListener("error", (e) => diagnostic("renderError", e.lineno, e.colno));
window.addEventListener("unhandledrejection", () => diagnostic("promiseError"));
mount(document.getElementById("root")!);
