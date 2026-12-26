// No "use client": server components also call buttonVariants, for links that look like buttons.
import { Button as ButtonPrimitive } from "@base-ui/react/button";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "cn";

// shadcn's button in the quiet-ui look: a pill, no ring, no shadow. The keyboard outline comes
// from globals.css. Touch screens get 44px targets.
const variants = cva(
  "inline-flex w-fit shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-full border border-transparent font-medium whitespace-nowrap transition-colors duration-150 ease-quiet select-none disabled:pointer-events-none disabled:opacity-45 pointer-coarse:min-h-11 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground hover:bg-primary-hover",
        outline:
          "border-input bg-card hover:bg-secondary aria-expanded:bg-secondary",
        secondary: "bg-secondary hover:bg-secondary-hover",
        ghost:
          "text-muted-foreground hover:bg-secondary hover:text-foreground aria-expanded:bg-secondary aria-expanded:text-foreground",
        // A tint, not solid red: deleting is available, never the most prominent action.
        destructive:
          "bg-destructive-tint text-destructive-foreground hover:bg-[color-mix(in_srgb,var(--destructive)_18%,var(--card))]",
      },
      size: {
        default: "h-9 px-3.5 text-sm",
        sm: "h-7.5 px-3 text-[13px]",
        // The landing page's one or two main actions.
        lg: "h-11 px-5 text-[15px]",
        icon: "size-9 pointer-coarse:min-w-11",
        "icon-sm": "size-7.5 pointer-coarse:min-w-11",
        "icon-xs":
          "size-6 pointer-coarse:min-w-11 [&_svg:not([class*='size-'])]:size-3",
      },
    },
    defaultVariants: { variant: "default", size: "default" },
  },
);

/** The classes alone, for links. cn() drops the ones a variant overrides (border-transparent). */
const buttonVariants = (props?: Parameters<typeof variants>[0]) =>
  cn(variants(props));

function Button({
  className,
  variant,
  size,
  ...props
}: Omit<ButtonPrimitive.Props, "className"> &
  VariantProps<typeof variants> & { className?: string }) {
  return (
    <ButtonPrimitive
      data-slot="button"
      className={cn(buttonVariants({ variant, size }), className)}
      {...props}
    />
  );
}

export { Button, buttonVariants };
