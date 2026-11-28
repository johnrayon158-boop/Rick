export function getSafeRedirectPath(value: string | null) {
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.includes("\\")) {
    return "/dashboard";
  }

  const destination = new URL(value, "https://jwl.invalid");

  if (destination.origin !== "https://jwl.invalid") {
    return "/dashboard";
  }

  return `${destination.pathname}${destination.search}${destination.hash}`;
}
