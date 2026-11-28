import {
  forwardRef,
  type InputHTMLAttributes,
  type ReactNode,
} from "react";

export const TextInput = forwardRef<
  HTMLInputElement,
  InputHTMLAttributes<HTMLInputElement>
>(function TextInput({ className = "", ...props }, ref) {
  return (
    <input
      className={`mt-2 block min-h-12 w-full rounded-xl border border-line bg-white px-3.5 py-3 text-base text-foreground outline-none transition placeholder:text-muted/70 focus:border-jwl-green focus:ring-4 focus:ring-jwl-sky/50 aria-[invalid=true]:border-red-500 aria-[invalid=true]:focus:ring-red-100 ${className}`}
      ref={ref}
      {...props}
    />
  );
});

export function FieldError({ children }: { children: ReactNode }) {
  return <p className="mt-1.5 text-sm font-medium text-red-700">{children}</p>;
}
