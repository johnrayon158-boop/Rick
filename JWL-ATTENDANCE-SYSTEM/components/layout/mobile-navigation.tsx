"use client";

import Link from "next/link";
import { useState } from "react";
import { Button } from "@/components/ui/button";

export function MobileNavigation({
  canManageStaff,
  section,
}: {
  canManageStaff: boolean;
  section: "dashboard" | "staff";
}) {
  const [isOpen, setIsOpen] = useState(false);
  const navigation = [
    { href: "/dashboard#overview", label: "Overview" },
    ...(canManageStaff ? [{ href: "/staff", label: "Staff management" }] : []),
    { href: "/dashboard#profile", label: "Staff profile" },
    { href: "/dashboard#permissions", label: "Permissions" },
  ];

  return (
    <div className="relative lg:hidden">
      <Button
        aria-controls="mobile-primary-navigation"
        aria-expanded={isOpen}
        aria-label={isOpen ? "Close navigation menu" : "Open navigation menu"}
        className="h-11 w-11 px-0"
        onClick={() => setIsOpen((open) => !open)}
        type="button"
        variant="outline"
      >
        <svg aria-hidden="true" className="h-5 w-5" fill="none" viewBox="0 0 24 24">
          {isOpen ? (
            <path
              d="m6 6 12 12M18 6 6 18"
              stroke="currentColor"
              strokeLinecap="round"
              strokeWidth="2"
            />
          ) : (
            <path
              d="M4 7h16M4 12h16M4 17h16"
              stroke="currentColor"
              strokeLinecap="round"
              strokeWidth="2"
            />
          )}
        </svg>
      </Button>
      {isOpen && (
        <nav
          aria-label="Mobile primary navigation"
          className="absolute left-0 top-14 z-40 w-56 rounded-2xl border border-line bg-white p-2 shadow-xl shadow-jwl-dark-green/10"
          id="mobile-primary-navigation"
        >
          {navigation.map((item, index) => (
            <Link
              aria-current={
                (section === "staff" && item.href === "/staff") ||
                (section === "dashboard" && index === 0)
                  ? "page"
                  : undefined
              }
              className={`block rounded-xl px-3 py-3 text-sm font-semibold ${
                (section === "staff" && item.href === "/staff") ||
                (section === "dashboard" && index === 0)
                  ? "bg-jwl-green text-white"
                  : "text-jwl-dark-green hover:bg-jwl-sky/35"
              }`}
              href={item.href}
              key={item.href}
              onClick={() => setIsOpen(false)}
            >
              {item.label}
            </Link>
          ))}
        </nav>
      )}
    </div>
  );
}
