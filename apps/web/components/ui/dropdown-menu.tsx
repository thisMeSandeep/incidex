"use client";

import { Menu as MenuPrimitive } from "@base-ui/react/menu";
import { CheckIcon } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";

// The parts used so far; `bunx shadcn add dropdown-menu` shows the rest (items, submenus...).
const DropdownMenu = MenuPrimitive.Root;
const DropdownMenuTrigger = MenuPrimitive.Trigger;
const DropdownMenuRadioGroup = MenuPrimitive.RadioGroup;

function DropdownMenuContent({ children }: { children: ReactNode }) {
  return (
    <MenuPrimitive.Portal>
      <MenuPrimitive.Positioner
        className="z-50 outline-hidden"
        align="end"
        sideOffset={6}
      >
        <MenuPrimitive.Popup className="min-w-36 rounded-lg border bg-popover p-1 text-sm text-popover-foreground shadow-float outline-hidden transition-opacity duration-100 ease-quiet data-ending-style:opacity-0 data-starting-style:opacity-0 motion-reduce:transition-none">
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
    <MenuPrimitive.RadioItem
      className="flex h-8 cursor-default items-center gap-2 rounded-md px-2 outline-hidden select-none data-highlighted:bg-accent pointer-coarse:h-11 [&_svg]:size-4 [&_svg]:text-muted-foreground"
      {...props}
    >
      {children}
      <MenuPrimitive.RadioItemIndicator className="ml-auto pl-4">
        <CheckIcon aria-hidden="true" />
      </MenuPrimitive.RadioItemIndicator>
    </MenuPrimitive.RadioItem>
  );
}

export {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
};
