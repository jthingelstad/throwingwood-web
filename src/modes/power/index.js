// Power Kubb's module (docs/MODES.md "The module"). A placeholder: its own lane fills it.
import { h } from "../../ui/dom.js";

export default {
  id: "power",
  name: "Power Kubb",
  hud: ({ root }) => {
    const line = h("p.visually-hidden", { role: "status" });
    root.append(line);
    return {
      update: (view) => {
        line.textContent = view.name ?? "Power Kubb";
      },
    };
  },
  fixtures: () => import("./fixtures.js"),
};
