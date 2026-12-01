import { Button as ButtonPrimitive } from "@base-ui/react/button"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "../utils"
import { useSketchBg, useSketchOutline } from "./sketch-provider"

const buttonVariants = cva(
  "group/button inline-flex shrink-0 items-center justify-center rounded-lg border border-transparent bg-clip-padding text-sm font-medium whitespace-nowrap transition-all outline-none select-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 active:not-aria-[haspopup]:translate-y-px disabled:pointer-events-none disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4 active:[&>svg:not([data-sketch-outline]):not([data-sketch-bg])]:animate-[sketch-icon-wiggle_180ms_ease-in-out_infinite]",
  {
    variants: {
      variant: {
        default:
          "isolate text-primary-foreground [--sketch-fill:var(--primary)] [--sketch-stroke:var(--primary)] [&>[data-sketch-outline]]:-z-10 hover:[--sketch-fill:color-mix(in_oklch,var(--primary),transparent_20%)]",
        outline:
          "bg-background hover:bg-muted hover:text-foreground aria-expanded:bg-muted aria-expanded:text-foreground dark:bg-input/30 dark:hover:bg-input/50",
        secondary:
          "isolate bg-secondary text-secondary-foreground hover:bg-[color-mix(in_oklch,var(--secondary),var(--foreground)_5%)] aria-expanded:bg-secondary aria-expanded:text-secondary-foreground [&>[data-sketch-bg]]:-z-10",
        ghost:
          "[--sketch-dash:6_4] hover:bg-muted hover:text-foreground hover:[--sketch-dash-animation:sketch-dash-boil_1s_steps(2)_infinite] aria-expanded:bg-muted aria-expanded:text-foreground dark:hover:bg-muted/50",
        destructive:
          "bg-destructive/10 text-destructive hover:bg-destructive/20 focus-visible:border-destructive/40 focus-visible:ring-destructive/20 dark:bg-destructive/20 dark:hover:bg-destructive/30 dark:focus-visible:ring-destructive/40",
        link: "text-primary [--sketch-stroke:var(--primary)] hover:text-primary/80",
      },
      size: {
        default:
          "h-8 gap-1.5 px-2.5 has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2",
        xs: "h-6 gap-1 rounded-[min(var(--radius-md),10px)] px-2 text-xs in-data-[slot=button-group]:rounded-lg has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5 [&_svg:not([class*='size-'])]:size-3",
        sm: "h-7 gap-1 rounded-[min(var(--radius-md),12px)] px-2.5 text-[0.8rem] in-data-[slot=button-group]:rounded-lg has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5 [&_svg:not([class*='size-'])]:size-3.5",
        lg: "h-9 gap-1.5 px-2.5 has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2",
        icon: "size-8",
        "icon-xs":
          "size-6 rounded-[min(var(--radius-md),10px)] in-data-[slot=button-group]:rounded-lg [&_svg:not([class*='size-'])]:size-3",
        "icon-sm":
          "size-7 rounded-[min(var(--radius-md),12px)] in-data-[slot=button-group]:rounded-lg",
        "icon-lg": "size-9",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

function Button({
	children,
  className,
  variant = "default",
  size = "default",
  ...props
}: ButtonPrimitive.Props & VariantProps<typeof buttonVariants>) {
	const sketchOutline = useSketchOutline({
		shape: variant === "link" ? "underline" : "rectangle",
	})
	const sketchBg = useSketchBg({  })

  return (
    <ButtonPrimitive
      data-slot="button"
      className={cn("relative", buttonVariants({ variant, size, className }))}
      {...props}
    >
		{children}
		{variant === "secondary" && (
			<svg
				aria-hidden="true"
				data-sketch-bg
				ref={sketchBg.ref}
				style={sketchBg.style}
			/>
		)}
		<svg
			aria-hidden="true"
			data-sketch-outline
			ref={sketchOutline.ref}
			style={sketchOutline.style}
		/>
	</ButtonPrimitive>
  )
}

const BUTTON_VARIANTS = [
  "default",
  "outline",
  "secondary",
  "ghost",
  "destructive",
  "link",
] as const satisfies readonly NonNullable<VariantProps<typeof buttonVariants>["variant"]>[]

const BUTTON_SIZES = [
  "xs",
  "sm",
  "default",
  "lg",
] as const satisfies readonly NonNullable<VariantProps<typeof buttonVariants>["size"]>[]

const ICON_BUTTON_SIZES = [
  "icon-xs",
  "icon-sm",
  "icon",
  "icon-lg",
] as const satisfies readonly NonNullable<VariantProps<typeof buttonVariants>["size"]>[]

export {
  Button,
  buttonVariants,
  BUTTON_VARIANTS,
  BUTTON_SIZES,
  ICON_BUTTON_SIZES,
}
