"use client";

export default function ErrorPage({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <main className="mx-auto flex min-h-screen w-full max-w-xl flex-col items-center justify-center gap-4 px-6 text-center">
      <h1 className="text-2xl font-bold text-jwl-dark-green">
        We could not load this page
      </h1>
      <p className="text-muted">
        Something went wrong. Please try again. If the problem continues,
        contact your administrator.
      </p>
      <button
        className="min-h-12 rounded-lg bg-jwl-green px-6 font-semibold text-white hover:bg-jwl-dark-green focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-jwl-green"
        onClick={reset}
        type="button"
      >
        Try again
      </button>
    </main>
  );
}
