"use client";

import Link from "next/link";
import { useState } from "react";
import { Button } from "@/components/ui/button";

export function MobileNavigation({
  canManageStaff,
  canManageDailyCodes,
  canRecordAttendance,
  canViewReports,
  canAccessCorrections,
  canViewAuditLogs,
  canManageSettings,
  section,
}: {
  canManageStaff: boolean;
  canManageDailyCodes: boolean;
  canRecordAttendance: boolean;
  canViewReports: boolean;
  canAccessCorrections: boolean;
  canViewAuditLogs: boolean;
  canManageSettings: boolean;
  section:
    | "dashboard"
    | "staff"
    | "daily-codes"
    | "attendance"
    | "reports"
    | "corrections"
    | "audit-logs"
    | "settings";
}) {
  const [isOpen, setIsOpen] = useState(false);
  const navigation = [
    { href: "/dashboard#overview", label: "Overview" },
    ...(canViewReports
      ? [{ href: "/reports", label: "Attendance reports" }]
      : []),
    ...(canManageStaff ? [{ href: "/staff", label: "Staff management" }] : []),
    ...(canManageDailyCodes
      ? [{ href: "/daily-codes", label: "Daily access code" }]
      : []),
    ...(canRecordAttendance
      ? [{ href: "/attendance", label: "My attendance" }]
      : []),
    ...(canAccessCorrections
      ? [{ href: "/corrections", label: "Correction requests" }]
      : []),
    ...(canViewAuditLogs
      ? [{ href: "/audit-logs", label: "Audit logs" }]
      : []),
    ...(canManageSettings
      ? [{ href: "/settings", label: "Admin settings" }]
      : []),
    { href: "/dashboard#profile", label: "Staff profile" },
    { href: "/dashboard#permissions", label: "Permissions" },
  ];

  function isActive(href: string, index: number) {
    if (section === "dashboard") return index === 0;
    if (section === "staff") return href === "/staff";
    if (section === "daily-codes") return href === "/daily-codes";
    if (section === "attendance") return href === "/attendance";
    if (section === "reports") return href === "/reports";
    if (section === "corrections") return href === "/corrections";
    if (section === "audit-logs") return href === "/audit-logs";
    if (section === "settings") return href === "/settings";
    return false;
  }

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
          {navigation.map((item, index) => {
            const active = isActive(item.href, index);
            return (
              <Link
                aria-current={active ? "page" : undefined}
                className={`block rounded-xl px-3 py-3 text-sm font-semibold ${active ? "bg-jwl-green text-white" : "text-jwl-dark-green hover:bg-jwl-sky/35"}`}
                href={item.href}
                key={item.href}
                onClick={() => setIsOpen(false)}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>
      )}
    </div>
  );
}
