export function isUnauthenticatedAuthError(error: {
  name: string;
  status?: number;
}) {
  return (
    error.name === "AuthSessionMissingError" ||
    error.status === 400 ||
    error.status === 401 ||
    error.status === 403
  );
}
