export function getSafeRedirectPath(value: string | null, origin: string) {
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.includes("\\")) {
    return "/dashboard";
  }

  const destination = new URL(value, origin);

  if (destination.origin !== origin) {
    return "/dashboard";
  }

  return `${destination.pathname}${destination.search}${destination.hash}`;
}
