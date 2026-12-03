"use client";
/** 列印／另存 PDF：使用瀏覽器內建列印（目的地選「另存為 PDF」） */
export default function PrintButton({ label = "列印／另存 PDF" }: { label?: string }) {
  return <button type="button" className="btn-primary print:hidden" onClick={() => window.print()}>{label}</button>;
}
