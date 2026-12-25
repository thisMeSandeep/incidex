import { userColor } from "@incidex/shared";
import { BotIcon } from "lucide-react";

const initials = (name: string) => {
  const words = name.trim().split(/\s+/);
  const first = words[0] ?? "";
  const last = words.length > 1 ? (words.at(-1) ?? "") : "";
  // [...text] keeps an accented letter or an emoji whole.
  return `${[...first][0] ?? ""}${[...last][0] ?? ""}`;
};

/**
 * People are round with their initials, on the colour their cursor has in the notes; agents
 * square with a robot, and nobody is a dashed outline. Decoration: the name must be in the text beside it.
 */
export function Avatar({
  id,
  name,
  type = "human",
}: {
  /** The person's user id: it picks the colour, so two people with one name differ. */
  id: string | null;
  name: string | null;
  type?: "human" | "agent";
}) {
  const look =
    name === null
      ? "rounded-full border border-dashed border-faint"
      : type === "agent"
        ? "rounded-md bg-agent-tint text-agent-foreground"
        : id
          ? "rounded-full text-white"
          : "rounded-full bg-secondary-hover";
  const person = name !== null && type === "human";
  return (
    <span
      aria-hidden="true"
      style={person && id ? { backgroundColor: userColor(id) } : undefined}
      className={`flex size-6 shrink-0 items-center justify-center text-[10px] font-medium uppercase [&_svg]:size-3.5 ${look}`}
    >
      {name !== null && (type === "agent" ? <BotIcon /> : initials(name))}
    </span>
  );
}
