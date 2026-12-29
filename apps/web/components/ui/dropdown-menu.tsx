"use client";

import { Menu as MenuPrimitive } from "@base-ui/react/menu";
import { cn } from "cn";
import { CheckIcon, ChevronRightIcon } from "lucide-react";
import type { ComponentProps } from "react";

const DropdownMenu = MenuPrimitive.Root;
const DropdownMenuTrigger = MenuPrimitive.Trigger;
const DropdownMenuGroup = MenuPrimitive.Group;
const DropdownMenuPortal = MenuPrimitive.Portal;
const DropdownMenuSub = MenuPrimitive.SubmenuRoot;
const DropdownMenuRadioGroup = MenuPrimitive.RadioGroup;

const itemClass =
  "flex min-h-8 cursor-default items-center gap-2 rounded-md px-2 py-1.5 outline-hidden select-none data-highlighted:bg-accent pointer-coarse:min-h-11 [&_svg]:size-4 [&_svg]:shrink-0 [&_svg:not([class*='text-'])]:text-muted-foreground";

function DropdownMenuContent({
  children,
  className,
  align = "end",
  alignOffset,
  side,
  sideOffset = 6,
  ...props
}: Omit<MenuPrimitive.Popup.Props, "className"> & {
  className?: string;
} & Pick<
    MenuPrimitive.Positioner.Props,
    "align" | "alignOffset" | "side" | "sideOffset"
  >) {
  return (
    <MenuPrimitive.Portal>
      <MenuPrimitive.Positioner
        className="z-50 outline-hidden"
        align={align}
        alignOffset={alignOffset}
        side={side}
        sideOffset={sideOffset}
      >
        <MenuPrimitive.Popup
          className={cn(
            "max-h-(--available-height) max-w-[calc(100vw-1rem)] overflow-y-auto min-w-[max(9rem,var(--anchor-width))] rounded-lg border bg-popover p-1 text-sm text-popover-foreground shadow-float outline-hidden transition-opacity duration-100 ease-quiet data-ending-style:opacity-0 data-starting-style:opacity-0 motion-reduce:transition-none",
            className,
          )}
          {...props}
        >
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

function DropdownMenuItem({
  className,
  ...props
}: Omit<MenuPrimitive.Item.Props, "className"> & {
  className?: string;
  inset?: boolean;
  variant?: "default" | "destructive";
}) {
  const { inset, variant, ...rest } = props;
  return (
    <MenuPrimitive.Item
      data-inset={inset}
      data-variant={variant}
      className={cn(
        itemClass,
        "data-inset:pl-8 data-[variant=destructive]:text-destructive-foreground",
        className,
      )}
      {...rest}
    />
  );
}

function DropdownMenuSubTrigger({
  className,
  children,
  ...props
}: Omit<MenuPrimitive.SubmenuTrigger.Props, "className"> & {
  className?: string;
}) {
  return (
    <MenuPrimitive.SubmenuTrigger
      className={cn(itemClass, "data-popup-open:bg-accent", className)}
      {...props}
    >
      {children}
      <ChevronRightIcon aria-hidden="true" className="ml-auto" />
    </MenuPrimitive.SubmenuTrigger>
  );
}

function DropdownMenuSubContent(
  props: ComponentProps<typeof DropdownMenuContent>,
) {
  return (
    <DropdownMenuContent
      align="start"
      side="inline-end"
      sideOffset={0}
      {...props}
    />
  );
}

/** The keys that do the same, at the end of an item. */
function DropdownMenuShortcut({ className, ...props }: ComponentProps<"span">) {
  return (
    <span
      className={cn("ml-auto pl-4 text-xs text-muted-foreground", className)}
      {...props}
    />
  );
}

/** An item that goes to a page. Pass a Next.js link as `render`. */
function DropdownMenuLinkItem(
  props: Omit<ComponentProps<typeof MenuPrimitive.LinkItem>, "className">,
) {
  return <MenuPrimitive.LinkItem className={itemClass} {...props} />;
}

/** Names the group it is in, for screen readers too. */
function DropdownMenuLabel({
  className,
  ...props
}: Omit<MenuPrimitive.GroupLabel.Props, "className"> & {
  className?: string;
}) {
  return (
    <MenuPrimitive.GroupLabel
      className={cn("px-2 py-1.5 text-xs text-muted-foreground", className)}
      {...props}
    />
  );
}

function DropdownMenuSeparator({ className }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={cn("-mx-1 my-1 h-px bg-border", className)}
    />
  );
}

export {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuLinkItem,
  DropdownMenuPortal,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
};
