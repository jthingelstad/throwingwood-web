// Baseball Kubb's module (docs/MODES.md "The module"). A placeholder: its own lane fills it.
import { h } from "../../ui/dom.js";

export default {
  id: "baseball",
  name: "Baseball Kubb",
  line: "Nine innings, runs win",
  home: { place: "Ballpark", line: "9 innings", go: "PLAY BALL" },
  hud: ({ root }) => {
    const line = h("p.visually-hidden", { role: "status" });
    root.append(line);
    return {
      update: (view) => {
        line.textContent = view.name ?? "Baseball Kubb";
      },
    };
  },
  fixtures: () => import("./fixtures.js"),
};
