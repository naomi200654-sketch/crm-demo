"use client";

export default function PrintButton() {
  return <button type="button" className="btn-primary print:hidden" onClick={() => window.print()}>列印 / 另存 PDF</button>;
}
