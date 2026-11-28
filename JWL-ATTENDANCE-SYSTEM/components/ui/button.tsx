import type { ButtonHTMLAttributes } from "react";

type ButtonVariant = "primary" | "secondary" | "outline" | "ghost";
type ButtonSize = "sm" | "md" | "lg";

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
}

const variants: Record<ButtonVariant, string> = {
  primary:
    "bg-jwl-green text-white shadow-sm hover:bg-jwl-dark-green focus-visible:outline-jwl-green",
  secondary:
    "bg-jwl-sky/50 text-jwl-dark-green hover:bg-jwl-sky focus-visible:outline-jwl-green",
  outline:
    "border border-line bg-white text-jwl-dark-green hover:border-jwl-green hover:bg-jwl-sky/20 focus-visible:outline-jwl-green",
  ghost:
    "text-jwl-dark-green hover:bg-jwl-sky/40 focus-visible:outline-jwl-green",
};

const sizes: Record<ButtonSize, string> = {
  sm: "min-h-9 px-3 text-sm",
  md: "min-h-11 px-4 text-sm",
  lg: "min-h-12 px-5 text-base",
};

export function Button({
  className = "",
  size = "md",
  variant = "primary",
  ...props
}: ButtonProps) {
  return (
    <button
      className={`inline-flex items-center justify-center gap-2 rounded-xl font-semibold transition-colors duration-150 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 disabled:pointer-events-none disabled:opacity-55 ${variants[variant]} ${sizes[size]} ${className}`}
      {...props}
    />
  );
}
