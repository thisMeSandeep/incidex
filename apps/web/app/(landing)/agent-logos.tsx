import { PlugIcon } from "lucide-react";

// Files in public/agents, as their makers draw them. Most have one fixed colour, which would
// vanish in one of the themes: those are masks in the text colour. The others keep their own.
const AGENTS: {
  name: string;
  file: string;
  ownColours?: true;
  padded?: true;
}[] = [
  { name: "Claude Code", file: "claude-code", ownColours: true },
  { name: "Codex", file: "codex" },
  { name: "Cursor", file: "cursor" },
  { name: "GitHub Copilot", file: "github-copilot" },
  { name: "Antigravity", file: "google-antigravity", ownColours: true },
  // Has empty space around it in its file.
  { name: "Windsurf", file: "windsurf", padded: true },
  { name: "OpenCode", file: "opencode" },
];

/** Agents that can connect. The last place says that the list is not closed. */
export function AgentLogos() {
  return (
    <div className="flex flex-col gap-7">
      <h2
        id="works-with"
        className="text-lg font-medium tracking-tight text-balance"
      >
        Works with the agents you already use
      </h2>
      <ul className="grid grid-cols-2 gap-x-6 gap-y-6 text-[15px] font-medium sm:grid-cols-4 xl:flex xl:justify-between">
        {AGENTS.map(({ name, file, ownColours, padded }) => {
          const url = `url(/agents/${file}.svg)`;
          return (
            <li key={file} className="flex items-center gap-2.5">
              <span
                aria-hidden="true"
                style={
                  ownColours ? { backgroundImage: url } : { maskImage: url }
                }
                className={`size-6 shrink-0 ${padded ? "scale-135" : ""} ${
                  ownColours
                    ? "bg-contain bg-center bg-no-repeat"
                    : "bg-current mask-contain mask-center mask-no-repeat"
                }`}
              />
              {name}
            </li>
          );
        })}
        <li className="flex items-center gap-2.5 text-muted-foreground">
          <PlugIcon aria-hidden="true" className="mx-0.5 size-5 shrink-0" />
          Any MCP client
        </li>
      </ul>
    </div>
  );
}
