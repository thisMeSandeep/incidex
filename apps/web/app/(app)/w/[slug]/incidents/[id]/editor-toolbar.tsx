"use client";

// Formatting for a shared editor (step U.6). Everything here can also be typed (Markdown, or the
// shortcut in the tooltip); this is for whoever does not know that. Arrow keys move along it.
import { Toolbar } from "@base-ui/react/toolbar";
import { type Editor, useEditorState } from "@tiptap/react";
import { cn } from "cn";
import {
  BoldIcon,
  CodeIcon,
  HeadingIcon,
  ItalicIcon,
  LinkIcon,
  ListIcon,
  ListOrderedIcon,
  type LucideIcon,
  Redo2Icon,
  SquareTerminalIcon,
  TextQuoteIcon,
  Undo2Icon,
} from "lucide-react";
import { type ReactNode, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Popover,
  PopoverContent,
  PopoverTitle,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Tooltip, TooltipProvider } from "@/components/ui/tooltip";
import { linkAddress } from "@/lib/link-address";
import { useHydrated } from "@/lib/use-hydrated";

interface Tool {
  label: string;
  icon: LucideIcon;
  /** Tiptap's name for its shortcut's keys. */
  keys: string;
  /** Without it, the button does something once and is never "on". */
  active?: (editor: Editor) => boolean;
  can?: (editor: Editor) => boolean;
  run: (editor: Editor) => void;
}

const GROUPS: Tool[][] = [
  [
    {
      label: "Heading",
      icon: HeadingIcon,
      keys: "Mod+Alt+2",
      active: (e) => e.isActive("heading"),
      // Any heading back to text, not only one of this size.
      run: (e) =>
        e.isActive("heading")
          ? e.chain().focus().setParagraph().run()
          : e.chain().focus().setHeading({ level: 2 }).run(),
    },
    {
      label: "Bold",
      icon: BoldIcon,
      keys: "Mod+B",
      active: (e) => e.isActive("bold"),
      run: (e) => e.chain().focus().toggleBold().run(),
    },
    {
      label: "Italic",
      icon: ItalicIcon,
      keys: "Mod+I",
      active: (e) => e.isActive("italic"),
      run: (e) => e.chain().focus().toggleItalic().run(),
    },
    {
      label: "Code",
      icon: CodeIcon,
      keys: "Mod+E",
      active: (e) => e.isActive("code"),
      run: (e) => e.chain().focus().toggleCode().run(),
    },
  ],
  [
    {
      label: "Bulleted list",
      icon: ListIcon,
      keys: "Mod+Shift+8",
      active: (e) => e.isActive("bulletList"),
      run: (e) => e.chain().focus().toggleBulletList().run(),
    },
    {
      label: "Numbered list",
      icon: ListOrderedIcon,
      keys: "Mod+Shift+7",
      active: (e) => e.isActive("orderedList"),
      run: (e) => e.chain().focus().toggleOrderedList().run(),
    },
    {
      label: "Quote",
      icon: TextQuoteIcon,
      keys: "Mod+Shift+B",
      active: (e) => e.isActive("blockquote"),
      run: (e) => e.chain().focus().toggleBlockquote().run(),
    },
    {
      label: "Code block",
      icon: SquareTerminalIcon,
      keys: "Mod+Alt+C",
      active: (e) => e.isActive("codeBlock"),
      run: (e) => e.chain().focus().toggleCodeBlock().run(),
    },
  ],
];
// Only this person's own changes: Collaboration's undo leaves the others' alone.
const HISTORY: Tool[] = [
  {
    label: "Undo",
    icon: Undo2Icon,
    keys: "Mod+Z",
    can: (e) => e.can().undo(),
    run: (e) => e.chain().focus().undo().run(),
  },
  {
    label: "Redo",
    icon: Redo2Icon,
    keys: "Mod+Shift+Z",
    can: (e) => e.can().redo(),
    run: (e) => e.chain().focus().redo().run(),
  },
];
const TOOLS = [...GROUPS.flat(), ...HISTORY];

export const toolClass =
  "flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors duration-150 ease-quiet hover:bg-secondary hover:text-foreground aria-pressed:bg-link-tint aria-pressed:text-link data-disabled:pointer-events-none data-disabled:opacity-45 pointer-coarse:size-11 [&_svg]:size-4";

interface Shown {
  on: boolean[];
  can: boolean[];
  link: boolean;
}

interface Extras {
  /** Before the buttons: what they work on, and a page's own tools (each a Toolbar.Button). */
  start?: ReactNode;
  className?: string;
}

/** `editor` is null until the document is there: the buttons wait in their place. */
export function EditorToolbar({
  editor,
  ...extras
}: { editor: Editor | null } & Extras) {
  // Apart, because useEditorState reads an editor it is first given, but one that comes later
  // only after its next change: the buttons would stay off until someone types.
  return editor ? (
    <LiveToolbar editor={editor} {...extras} />
  ) : (
    <Buttons editor={null} state={null} {...extras} />
  );
}

function LiveToolbar({ editor, ...extras }: { editor: Editor } & Extras) {
  // Only what the buttons show, so typing does not render them each time.
  const state = useEditorState({
    editor,
    selector: ({ editor: e }): Shown | null =>
      e.isDestroyed
        ? null
        : {
            on: TOOLS.map((tool) => tool.active?.(e) ?? false),
            can: TOOLS.map((tool) => tool.can?.(e) ?? true),
            link: e.isActive("link"),
          },
  });
  return <Buttons editor={editor} state={state} {...extras} />;
}

function Buttons({
  editor,
  state,
  start,
  className,
}: {
  editor: Editor | null;
  state: Shown | null;
} & Extras) {
  const tool = (one: Tool) => {
    const i = TOOLS.indexOf(one);
    return (
      <ToolButton
        key={one.label}
        tool={one}
        editor={editor}
        on={state?.on[i] ?? false}
        can={state?.can[i] ?? false}
      />
    );
  };
  return (
    <TooltipProvider>
      <Toolbar.Root
        aria-label="Formatting"
        // One row that scrolls on a phone: more would leave little room for the text.
        className={cn(
          "flex items-center gap-0.5 overflow-x-auto border-b p-1 [scrollbar-width:none] md:flex-wrap pointer-coarse:gap-0",
          className,
        )}
      >
        {start}
        {GROUPS.map((group) => (
          <Toolbar.Group key={group[0]?.label} className="contents">
            {group.map(tool)}
          </Toolbar.Group>
        ))}
        <LinkTool editor={editor} on={state?.link ?? false} />
        <Toolbar.Group className="ml-auto flex gap-0.5">
          {HISTORY.map(tool)}
        </Toolbar.Group>
      </Toolbar.Root>
    </TooltipProvider>
  );
}

function ToolButton({
  tool,
  editor,
  on,
  can,
}: {
  tool: Tool;
  editor: Editor | null;
  on: boolean;
  can: boolean;
}) {
  const { label, icon: Icon, keys, active, run } = tool;
  return (
    <Tooltip side="top" label={<Named label={label} keys={keys} />}>
      <Toolbar.Button
        aria-label={label}
        aria-pressed={active ? on : undefined}
        disabled={!editor || !can}
        // The text keeps its focus and selection while the mouse is on a button.
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => editor && run(editor)}
        className={toolClass}
      >
        <Icon aria-hidden="true" />
      </Toolbar.Button>
    </Tooltip>
  );
}

function Named({ label, keys }: { label: string; keys: string }) {
  const mac = useHydrated() && /Mac|iPhone|iPad/.test(navigator.userAgent);
  const shown = mac
    ? keys
        .replace("Mod", "⌘")
        .replace("Alt", "⌥")
        .replace("Shift", "⇧")
        .replaceAll("+", "")
    : keys.replace("Mod", "Ctrl");
  return (
    <>
      {label} <span className="ml-1 text-muted-foreground">{shown}</span>
    </>
  );
}

function LinkTool({ editor, on }: { editor: Editor | null; on: boolean }) {
  const [open, setOpen] = useState(false);
  const [address, setAddress] = useState("");
  const [problem, setProblem] = useState<string>();
  const input = useRef<HTMLInputElement>(null);

  function save() {
    if (!editor) return;
    const href = linkAddress(address);
    if (!href) {
      setProblem("Enter a web address, like example.com/graph");
      input.current?.focus();
      return;
    }
    const chain = editor.chain().focus();
    if (editor.isActive("link")) {
      chain.extendMarkRange("link").setLink({ href }).run();
    } else if (editor.state.selection.empty) {
      // Nothing selected: the address is its own text.
      chain
        .insertContent({
          type: "text",
          text: address.trim(),
          marks: [{ type: "link", attrs: { href } }],
        })
        .run();
    } else {
      chain.setLink({ href }).run();
    }
    setOpen(false);
  }

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        if (next) {
          setAddress(editor?.getAttributes("link").href ?? "");
          setProblem(undefined);
        }
        setOpen(next);
      }}
    >
      <PopoverTrigger
        disabled={!editor}
        render={
          <Toolbar.Button
            aria-label="Link"
            title="Link"
            className={cn(toolClass, on && "bg-link-tint text-link")}
          />
        }
      >
        <LinkIcon aria-hidden="true" />
      </PopoverTrigger>
      <PopoverContent>
        <PopoverTitle className="font-medium">Link</PopoverTitle>
        <form
          noValidate
          className="mt-2 flex flex-col gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            save();
          }}
        >
          <Input
            ref={input}
            type="url"
            inputMode="url"
            autoComplete="off"
            aria-label="Address"
            aria-invalid={Boolean(problem)}
            placeholder="https://"
            value={address}
            onChange={(event) => setAddress(event.target.value)}
          />
          {problem && <Problem>{problem}</Problem>}
          <div className="flex gap-2">
            <Button type="submit" size="sm">
              {on ? "Change" : "Add link"}
            </Button>
            {on && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  editor
                    ?.chain()
                    .focus()
                    .extendMarkRange("link")
                    .unsetLink()
                    .run();
                  setOpen(false);
                }}
              >
                Remove
              </Button>
            )}
          </div>
        </form>
      </PopoverContent>
    </Popover>
  );
}

function Problem({ children }: { children: ReactNode }) {
  return (
    <p role="alert" className="text-xs text-destructive-foreground">
      {children}
    </p>
  );
}
