"use client";

import { Menu as MenuPrimitive } from "@base-ui/react/menu";
import { CheckIcon } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";

// The parts used so far; `bunx shadcn add dropdown-menu` shows the rest (submenus...).
const DropdownMenu = MenuPrimitive.Root;
const DropdownMenuTrigger = MenuPrimitive.Trigger;
const DropdownMenuGroup = MenuPrimitive.Group;
const DropdownMenuRadioGroup = MenuPrimitive.RadioGroup;

const itemClass =
  "flex min-h-8 cursor-default items-center gap-2 rounded-md px-2 py-1.5 outline-hidden select-none data-highlighted:bg-accent pointer-coarse:min-h-11 [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-muted-foreground";

function DropdownMenuContent({
  children,
  align = "end",
}: {
  children: ReactNode;
  align?: "start" | "end";
}) {
  return (
    <MenuPrimitive.Portal>
      <MenuPrimitive.Positioner
        className="z-50 outline-hidden"
        align={align}
        sideOffset={6}
      >
        <MenuPrimitive.Popup className="max-h-(--available-height) max-w-[calc(100vw-1rem)] overflow-y-auto min-w-[max(9rem,var(--anchor-width))] rounded-lg border bg-popover p-1 text-sm text-popover-foreground shadow-float outline-hidden transition-opacity duration-100 ease-quiet data-ending-style:opacity-0 data-starting-style:opacity-0 motion-reduce:transition-none">
          {children}
        </MenuPrimitive.Popup>
      </MenuPrimitive.Positioner>
    </MenuPrimitive.Portal>
  );
}

function DropdownMenuRadioItem({
  children,
  ...props
}: Omit<ComponentProps<typeof MenuPrimitive.RadioItem>, "className">) {
  return (
    <MenuPrimitive.RadioItem className={itemClass} {...props}>
      {children}
      <MenuPrimitive.RadioItemIndicator className="ml-auto pl-4">
        <CheckIcon aria-hidden="true" />
      </MenuPrimitive.RadioItemIndicator>
    </MenuPrimitive.RadioItem>
  );
}

function DropdownMenuItem(
  props: Omit<ComponentProps<typeof MenuPrimitive.Item>, "className">,
) {
  return <MenuPrimitive.Item className={itemClass} {...props} />;
}

/** An item that goes to a page. Pass a Next.js link as `render`. */
function DropdownMenuLinkItem(
  props: Omit<ComponentProps<typeof MenuPrimitive.LinkItem>, "className">,
) {
  return <MenuPrimitive.LinkItem className={itemClass} {...props} />;
}

/** Names the group it is in, for screen readers too. */
function DropdownMenuLabel({ children }: { children: ReactNode }) {
  return (
    <MenuPrimitive.GroupLabel className="px-2 py-1.5 text-xs text-muted-foreground">
      {children}
    </MenuPrimitive.GroupLabel>
  );
}

function DropdownMenuSeparator() {
  return <div aria-hidden="true" className="-mx-1 my-1 h-px bg-border" />;
}

export {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuLinkItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
};
