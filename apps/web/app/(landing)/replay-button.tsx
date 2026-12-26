import { PlayIcon, SquareIcon } from "lucide-react";
import { Button } from "@/components/ui/button";

export function ReplayButton({
  playing,
  about,
  onClick,
}: {
  playing: boolean;
  /** What it replays, for a screen reader that hears only the button. */
  about: string;
  onClick: () => void;
}) {
  return (
    <Button
      variant="outline"
      size="sm"
      className="text-foreground"
      onClick={onClick}
    >
      {playing ? (
        <SquareIcon aria-hidden="true" />
      ) : (
        <PlayIcon aria-hidden="true" />
      )}
      {/* As wide as the longer word, so the button does not change size. */}
      <span className="grid">
        <span className="invisible col-start-1 row-start-1" aria-hidden="true">
          Replay
        </span>
        <span className="col-start-1 row-start-1">
          {playing ? "Stop" : "Replay"}
        </span>
      </span>
      <span className="sr-only"> {about}</span>
    </Button>
  );
}
