"use client";

import { Tabs as TabsPrimitive } from "@base-ui/react/tabs";
import { cn } from "cn";

// shadcn's tabs in the quiet-ui look: a grey track, the chosen one a white pill with a border.
// For parts inside a card or a page's tab; a page's own tabs are links with an address.
const Tabs = TabsPrimitive.Root;
const TabsContent = TabsPrimitive.Panel;

function TabsList({
  className,
  ...props
}: Omit<TabsPrimitive.List.Props, "className"> & { className?: string }) {
  return (
    <TabsPrimitive.List
      className={cn(
        "flex w-fit max-w-full gap-1 rounded-full bg-secondary p-1",
        className,
      )}
      {...props}
    />
  );
}

function TabsTrigger({
  className,
  ...props
}: Omit<TabsPrimitive.Tab.Props, "className"> & { className?: string }) {
  return (
    <TabsPrimitive.Tab
      className={cn(
        "flex min-h-8 min-w-0 cursor-pointer items-center justify-center gap-1.5 rounded-full border border-transparent px-3.5 py-1 text-sm font-medium text-muted-foreground transition-colors duration-150 ease-quiet select-none hover:text-foreground data-active:border-input data-active:bg-card data-active:text-foreground pointer-coarse:min-h-11",
        className,
      )}
      {...props}
    />
  );
}

export { Tabs, TabsContent, TabsList, TabsTrigger };
