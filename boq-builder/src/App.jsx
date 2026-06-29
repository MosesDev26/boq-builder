import React, { useState, useRef, useEffect } from "react";
import * as XLSX from "xlsx";
import { Plus, Trash2, Loader2, Ruler, FileDown, Sparkles, AlertCircle, Upload, CheckCircle2, X } from "lucide-react";
import { supabase } from "./supabaseClient";

// ---------- Static rate book (placeholder Nigerian-style unit rates, NGN) ----------
const RATE_BOOK = [
  { keywords: ["excavat"], unit: "m³", rate: 4500, section: "Substructure" },
  { keywords: ["concrete", "blinding"], unit: "m³", rate: 85000, section: "Substructure" },
  { keywords: ["concrete", "column", "beam", "slab", "foundation"], unit: "m³", rate: 95000, section: "Substructure" },
  { keywords: ["blockwork", "block wall", "4 inch", "9 inch", "block"], unit: "m²", rate: 7500, section: "Superstructure" },
  { keywords: ["plaster", "render", "screed"], unit: "m²", rate: 2800, section: "Finishes" },
  { keywords: ["paint", "emulsion"], unit: "m²", rate: 1500, section: "Finishes" },
  { keywords: ["tile", "tiling", "floor finish"], unit: "m²", rate: 6500, section: "Finishes" },
  { keywords: ["roof", "roofing", "truss"], unit: "m²", rate: 12000, section: "Roofing" },
  { keywords: ["door"], unit: "no", rate: 45000, section: "Finishes" },
  { keywords: ["window"], unit: "no", rate: 38000, section: "Finishes" },
  { keywords: ["reinforcement", "rebar", "rod"], unit: "kg", rate: 1200, section: "Substructure" },
  { keywords: ["formwork", "shuttering"], unit: "m²", rate: 3200, section: "Substructure" },
  { keywords: ["damp proof", "dpm", "dpc"], unit: "m²", rate: 1800, section: "Substructure" },
  { keywords: ["filling", "hardcore", "fill"], unit: "m³", rate: 3500, section: "Substructure" },
];

function guessRate(description, customBook) {
  const d = description.toLowerCase();
  // Custom (firm-uploaded) rates take priority over the placeholder book
  if (customBook && customBook.length) {
    for (const entry of customBook) {
      if (entry.keywords.some((k) => d.includes(k))) return entry;
    }
  }
  for (const entry of RATE_BOOK) {
    if (entry.keywords.some((k) => d.includes(k))) return entry;
  }
  return { unit: "m²", rate: 5000, section: "Unclassified" };
}

// ---------- Excel rate-sheet parsing ----------
// Expected columns (header row, any order, case-insensitive):
// Description | Unit | Rate | Section  (Section optional -> defaults to "Imported")
function parseRateSheet(workbook) {
  const sheetName = workbook.SheetNames[0];
  const sheet = workbook.Sheets[sheetName];
  const rows = XLSX.utils.sheet_to_json(sheet, { defval: "" });

  if (!rows.length) throw new Error("The sheet appears to be empty.");

  const sample = rows[0];
  const keys = Object.keys(sample);
  const findKey = (...candidates) =>
    keys.find((k) => candidates.some((c) => k.toLowerCase().trim() === c));

  const descKey = findKey("description", "item", "item description");
  const unitKey = findKey("unit", "uom");
  const rateKey = findKey("rate", "rate (ngn)", "unit rate", "price");
  const sectionKey = findKey("section", "category", "trade");

  if (!descKey || !rateKey) {
    throw new Error(
      'Couldn\'t find "Description" and "Rate" columns. Make sure your header row includes at least Description and Rate.'
    );
  }

  const parsed = rows
    .map((row) => {
      const description = String(row[descKey] || "").trim();
      const rate = parseFloat(row[rateKey]);
      if (!description || isNaN(rate)) return null;
      return {
        keywords: [description.toLowerCase()],
        label: description,
        unit: unitKey ? String(row[unitKey] || "m²").trim() : "m²",
        rate,
        section: sectionKey ? String(row[sectionKey] || "Imported").trim() : "Imported",
      };
    })
    .filter(Boolean);

  if (!parsed.length) throw new Error("No valid rows found — check that the Rate column contains numbers.");
  return parsed;
}

function downloadRateTemplate() {
  const ws = XLSX.utils.aoa_to_sheet([
    ["Description", "Unit", "Rate", "Section"],
    ["Excavation for foundation", "m³", 4500, "Substructure"],
    ["225mm blockwork", "m²", 7800, "Superstructure"],
    ["Ceramic floor tiling", "m²", 6800, "Finishes"],
  ]);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Rates");
  XLSX.writeFile(wb, "rate_sheet_template.xlsx");
}

function fmt(n) {
  return new Intl.NumberFormat("en-NG", { maximumFractionDigits: 2 }).format(n);
}

// ---------- AI parsing call (via Supabase Edge Function — keeps your API key server-side) ----------
async function parseWithAI(description) {
  const { data, error } = await supabase.functions.invoke("parse-item", {
    body: { description },
  });
  if (error) throw error;
  if (data?.error) throw new Error(typeof data.error === "string" ? data.error : "AI parsing failed.");
  return data;
}

function computeQuantity(parsed) {
  switch (parsed.method) {
    case "volume":
      return (parsed.length_m || 0) * (parsed.width_m || 0) * (parsed.height_m || 0);
    case "area":
      return (parsed.length_m || 0) * (parsed.height_m || parsed.width_m || 0);
    case "length":
      return parsed.length_m || 0;
    case "count":
      return parsed.count || 1;
    default:
      return 0;
  }
}

// ---------- Main component ----------
export default function BOQBuilder() {
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [items, setItems] = useState([]);
  const [projectName, setProjectName] = useState("Untitled Project");
  const [customRates, setCustomRates] = useState(null); // null = using placeholder book
  const [rateFileName, setRateFileName] = useState("");
  const [rateError, setRateError] = useState("");
  const inputRef = useRef(null);
  const fileInputRef = useRef(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  async function handleRateFile(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    setRateError("");
    try {
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: "array" });
      const parsed = parseRateSheet(wb);
      setCustomRates(parsed);
      setRateFileName(file.name);
    } catch (err) {
      setRateError(err.message || "Couldn't read that file. Make sure it's a valid .xlsx or .csv.");
    } finally {
      e.target.value = "";
    }
  }

  function clearRates() {
    setCustomRates(null);
    setRateFileName("");
    setRateError("");
  }

  async function handleAdd() {
    if (!input.trim()) return;
    setLoading(true);
    setError("");
    try {
      const parsed = await parseWithAI(input.trim());
      const qty = computeQuantity(parsed);
      const rateInfo = guessRate(parsed.item, customRates);
      const unit = parsed.unit || rateInfo.unit;
      const section = parsed.section || rateInfo.section;
      const rate = rateInfo.rate;
      const amount = qty * rate;

      setItems((prev) => [
        ...prev,
        {
          id: Date.now(),
          description: parsed.item,
          raw: input.trim(),
          unit,
          quantity: qty,
          rate,
          amount,
          section,
          dims: {
            l: parsed.length_m,
            w: parsed.width_m,
            h: parsed.height_m,
            c: parsed.count,
          },
          method: parsed.method,
        },
      ]);
      setInput("");
    } catch (e) {
      setError("Couldn't parse that item. Try rephrasing with dimensions, e.g. \"excavation 10m x 5m x 1.5m\".");
    } finally {
      setLoading(false);
      inputRef.current?.focus();
    }
  }

  function updateField(id, field, value) {
    setItems((prev) =>
      prev.map((it) => {
        if (it.id !== id) return it;
        const updated = { ...it, [field]: value };
        if (field === "quantity" || field === "rate") {
          updated.amount = Number(updated.quantity) * Number(updated.rate);
        }
        return updated;
      })
    );
  }

  function removeItem(id) {
    setItems((prev) => prev.filter((it) => it.id !== id));
  }

  function exportCSV() {
    const header = ["#", "Description", "Unit", "Quantity", "Rate (NGN)", "Amount (NGN)", "Section"];
    const rows = items.map((it, i) => [
      i + 1,
      it.description,
      it.unit,
      it.quantity.toFixed(2),
      it.rate,
      it.amount.toFixed(2),
      it.section,
    ]);
    const csv = [header, ...rows].map((r) => r.map((c) => `"${c}"`).join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${projectName.replace(/\s+/g, "_")}_BOQ.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const total = items.reduce((s, it) => s + it.amount, 0);
  const sections = [...new Set(items.map((i) => i.section))];

  return (
    <div style={styles.page}>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Space+Grotesk:wght@500;600;700&family=JetBrains+Mono:wght@400;500;600&display=swap');
        * { box-sizing: border-box; }
        body { margin: 0; }
        .boq-input::placeholder { color: #8a8475; }
        .boq-row:hover { background: #FBF7EE; }
        .boq-btn:focus-visible, .boq-input:focus-visible, .boq-field:focus-visible { outline: 2px solid #D4571C; outline-offset: 2px; }
        @media (max-width: 720px) {
          .boq-table-wrap { overflow-x: auto; }
        }
      `}</style>

      {/* Header / hero */}
      <header style={styles.header}>
        <div style={styles.gridLines} aria-hidden="true" />
        <div style={styles.headerInner}>
          <div style={styles.eyebrow}>BILL OF QUANTITIES — DRAFT INSTRUMENT</div>
          <input
            value={projectName}
            onChange={(e) => setProjectName(e.target.value)}
            style={styles.projectInput}
            aria-label="Project name"
          />
          <div style={styles.headerSub}>
            Describe a work item in plain language. The system measures it, classifies it, and prices it.
          </div>
        </div>
      </header>

      <main style={styles.main}>
        {/* Rate sheet import */}
        <div style={styles.rateCard}>
          <div style={styles.rateCardLeft}>
            {customRates ? (
              <CheckCircle2 size={16} color="#2F7D52" style={{ flexShrink: 0 }} />
            ) : (
              <Upload size={16} color="#7A8FA6" style={{ flexShrink: 0 }} />
            )}
            <div>
              <div style={styles.rateCardTitle}>
                {customRates
                  ? `Using your rates — ${rateFileName} (${customRates.length} items)`
                  : "Using placeholder demo rates"}
              </div>
              <div style={styles.rateCardSub}>
                {customRates
                  ? "Your uploaded rates take priority over the built-in demo book."
                  : "Upload your firm's rate sheet (.xlsx/.csv) to price items with real, current rates."}
              </div>
            </div>
          </div>
          <div style={styles.rateCardActions}>
            {customRates && (
              <button className="boq-btn" style={styles.ghostBtn} onClick={clearRates}>
                <X size={13} /> Clear
              </button>
            )}
            <button className="boq-btn" style={styles.ghostBtn} onClick={downloadRateTemplate}>
              Template
            </button>
            <button className="boq-btn" style={styles.uploadBtn} onClick={() => fileInputRef.current?.click()}>
              <Upload size={13} /> {customRates ? "Replace" : "Upload"} rate sheet
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept=".xlsx,.xls,.csv"
              style={{ display: "none" }}
              onChange={handleRateFile}
            />
          </div>
        </div>
        {rateError && (
          <div style={styles.errorBox}>
            <AlertCircle size={16} style={{ flexShrink: 0, marginTop: 1 }} />
            <span>{rateError}</span>
          </div>
        )}

        {/* Input bar */}
        <div style={styles.inputCard}>
          <Ruler size={18} color="#1F3A5F" style={{ flexShrink: 0 }} />
          <input
            ref={inputRef}
            className="boq-input"
            style={styles.input}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && !loading && handleAdd()}
            placeholder='e.g. "excavation for foundation 10m x 5m x 1.5m deep"'
          />
          <button
            className="boq-btn"
            style={{ ...styles.addBtn, opacity: loading ? 0.6 : 1 }}
            onClick={handleAdd}
            disabled={loading}
          >
            {loading ? <Loader2 size={16} className="spin" style={{ animation: "spin 1s linear infinite" }} /> : <Plus size={16} />}
            {loading ? "Reading…" : "Add item"}
          </button>
        </div>
        <style>{`@keyframes spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }`}</style>

        {error && (
          <div style={styles.errorBox}>
            <AlertCircle size={16} style={{ flexShrink: 0, marginTop: 1 }} />
            <span>{error}</span>
          </div>
        )}

        {items.length === 0 && !loading && (
          <div style={styles.empty}>
            <Sparkles size={20} color="#B8AE98" />
            <div>No items yet. Add your first measured item above — try a wall, an excavation, or a door.</div>
          </div>
        )}

        {/* Table grouped by section */}
        {sections.map((section) => {
          const sectionItems = items.filter((i) => i.section === section);
          const sectionTotal = sectionItems.reduce((s, i) => s + i.amount, 0);
          return (
            <div key={section} style={styles.sectionBlock}>
              <div style={styles.sectionLabel}>
                <span>{section}</span>
                <span style={styles.sectionTotal}>₦{fmt(sectionTotal)}</span>
              </div>
              <div className="boq-table-wrap">
                <table style={styles.table}>
                  <thead>
                    <tr>
                      <th style={styles.th}>#</th>
                      <th style={{ ...styles.th, textAlign: "left", width: "34%" }}>Description</th>
                      <th style={styles.th}>Unit</th>
                      <th style={styles.th}>Qty</th>
                      <th style={styles.th}>Rate (₦)</th>
                      <th style={styles.th}>Amount (₦)</th>
                      <th style={styles.th}></th>
                    </tr>
                  </thead>
                  <tbody>
                    {sectionItems.map((it, idx) => (
                      <tr key={it.id} className="boq-row">
                        <td style={styles.tdNum}>{String(idx + 1).padStart(2, "0")}</td>
                        <td style={{ ...styles.td, textAlign: "left" }}>{it.description}</td>
                        <td style={styles.tdMono}>{it.unit}</td>
                        <td style={styles.tdMono}>
                          <input
                            className="boq-field"
                            style={styles.cellInput}
                            type="number"
                            value={it.quantity.toFixed(2)}
                            onChange={(e) => updateField(it.id, "quantity", parseFloat(e.target.value) || 0)}
                          />
                        </td>
                        <td style={styles.tdMono}>
                          <input
                            className="boq-field"
                            style={styles.cellInput}
                            type="number"
                            value={it.rate}
                            onChange={(e) => updateField(it.id, "rate", parseFloat(e.target.value) || 0)}
                          />
                        </td>
                        <td style={styles.tdMonoBold}>{fmt(it.amount)}</td>
                        <td style={styles.td}>
                          <button
                            className="boq-btn"
                            style={styles.deleteBtn}
                            onClick={() => removeItem(it.id)}
                            aria-label="Remove item"
                          >
                            <Trash2 size={14} />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          );
        })}

        {items.length > 0 && (
          <div style={styles.totalBar}>
            <div style={styles.totalLabel}>GRAND TOTAL</div>
            <div style={styles.totalValue}>₦{fmt(total)}</div>
          </div>
        )}

        {items.length > 0 && (
          <button className="boq-btn" style={styles.exportBtn} onClick={exportCSV}>
            <FileDown size={16} />
            Export as CSV
          </button>
        )}

        <div style={styles.footnote}>
          Rates are placeholder estimates for prototyping — replace with current NIQS / market rates before
          real use. Quantities and rates in the table above are editable.
        </div>
      </main>
    </div>
  );
}

// ---------- Styles ----------
const styles = {
  page: {
    minHeight: "100vh",
    background: "#F4F0E6",
    fontFamily: "'Space Grotesk', sans-serif",
    color: "#1F3A5F",
    paddingBottom: 60,
  },
  header: {
    position: "relative",
    background: "#1F3A5F",
    overflow: "hidden",
    padding: "40px 24px 32px",
  },
  gridLines: {
    position: "absolute",
    inset: 0,
    backgroundImage:
      "linear-gradient(rgba(255,255,255,0.06) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.06) 1px, transparent 1px)",
    backgroundSize: "28px 28px",
  },
  headerInner: { position: "relative", maxWidth: 880, margin: "0 auto" },
  eyebrow: {
    fontFamily: "'JetBrains Mono', monospace",
    fontSize: 11,
    letterSpacing: "0.12em",
    color: "#D4571C",
    marginBottom: 10,
  },
  projectInput: {
    fontFamily: "'Space Grotesk', sans-serif",
    fontWeight: 700,
    fontSize: "clamp(24px, 4vw, 34px)",
    color: "#F4F0E6",
    background: "transparent",
    border: "none",
    borderBottom: "2px solid rgba(244,240,230,0.25)",
    padding: "4px 0",
    width: "100%",
    maxWidth: 500,
  },
  headerSub: { marginTop: 14, color: "#C7D1DD", fontSize: 14, maxWidth: 520, lineHeight: 1.5 },
  main: { maxWidth: 880, margin: "0 auto", padding: "28px 24px 0" },
  rateCard: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 16,
    flexWrap: "wrap",
    background: "#FFFDF8",
    border: "1px solid #E2DBC8",
    borderRadius: 10,
    padding: "12px 16px",
    marginBottom: 14,
  },
  rateCardLeft: { display: "flex", alignItems: "flex-start", gap: 10 },
  rateCardTitle: { fontSize: 13.5, fontWeight: 600, color: "#1F3A5F" },
  rateCardSub: { fontSize: 12, color: "#9B927C", marginTop: 2, maxWidth: 360 },
  rateCardActions: { display: "flex", gap: 8, flexWrap: "wrap" },
  ghostBtn: {
    display: "flex",
    alignItems: "center",
    gap: 5,
    background: "transparent",
    border: "1px solid #D9D1BB",
    color: "#7A8FA6",
    borderRadius: 6,
    padding: "7px 10px",
    fontSize: 12,
    fontWeight: 600,
    cursor: "pointer",
    whiteSpace: "nowrap",
  },
  uploadBtn: {
    display: "flex",
    alignItems: "center",
    gap: 6,
    background: "#1F3A5F",
    color: "#F4F0E6",
    border: "none",
    borderRadius: 6,
    padding: "7px 12px",
    fontSize: 12,
    fontWeight: 600,
    cursor: "pointer",
    whiteSpace: "nowrap",
  },
  inputCard: {
    display: "flex",
    alignItems: "center",
    gap: 10,
    background: "#FFFDF8",
    border: "1px solid #E2DBC8",
    borderRadius: 10,
    padding: "10px 14px",
    boxShadow: "0 1px 0 rgba(0,0,0,0.02)",
  },
  input: {
    flex: 1,
    border: "none",
    outline: "none",
    background: "transparent",
    fontSize: 15,
    fontFamily: "'Space Grotesk', sans-serif",
    color: "#1F3A5F",
  },
  addBtn: {
    display: "flex",
    alignItems: "center",
    gap: 6,
    background: "#D4571C",
    color: "#FFFDF8",
    border: "none",
    borderRadius: 7,
    padding: "9px 14px",
    fontSize: 13,
    fontWeight: 600,
    cursor: "pointer",
    whiteSpace: "nowrap",
  },
  errorBox: {
    display: "flex",
    gap: 8,
    alignItems: "flex-start",
    background: "#FBEAE2",
    color: "#8A3A1A",
    border: "1px solid #EFC6AE",
    borderRadius: 8,
    padding: "10px 12px",
    fontSize: 13,
    marginTop: 12,
  },
  empty: {
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    gap: 10,
    textAlign: "center",
    color: "#9B927C",
    fontSize: 14,
    padding: "56px 20px",
    border: "1px dashed #D9D1BB",
    borderRadius: 10,
    marginTop: 16,
  },
  sectionBlock: { marginTop: 22 },
  sectionLabel: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "baseline",
    fontFamily: "'JetBrains Mono', monospace",
    fontSize: 12,
    letterSpacing: "0.08em",
    color: "#7A8FA6",
    textTransform: "uppercase",
    borderBottom: "1px solid #DDD5BF",
    paddingBottom: 6,
    marginBottom: 4,
  },
  sectionTotal: { color: "#1F3A5F", fontWeight: 600 },
  table: { width: "100%", borderCollapse: "collapse", fontSize: 13.5 },
  th: {
    textAlign: "center",
    fontFamily: "'JetBrains Mono', monospace",
    fontSize: 10.5,
    letterSpacing: "0.06em",
    color: "#A9A089",
    fontWeight: 500,
    padding: "8px 6px",
    textTransform: "uppercase",
  },
  td: { padding: "9px 6px", textAlign: "center", borderTop: "1px solid #ECE6D6" },
  tdNum: {
    padding: "9px 6px",
    textAlign: "center",
    borderTop: "1px solid #ECE6D6",
    fontFamily: "'JetBrains Mono', monospace",
    color: "#B8AE98",
    fontSize: 12,
  },
  tdMono: {
    padding: "6px",
    textAlign: "center",
    borderTop: "1px solid #ECE6D6",
    fontFamily: "'JetBrains Mono', monospace",
    fontSize: 13,
  },
  tdMonoBold: {
    padding: "9px 6px",
    textAlign: "center",
    borderTop: "1px solid #ECE6D6",
    fontFamily: "'JetBrains Mono', monospace",
    fontWeight: 600,
    fontSize: 13,
  },
  cellInput: {
    width: 76,
    textAlign: "center",
    border: "1px solid transparent",
    borderRadius: 5,
    padding: "4px 4px",
    fontFamily: "'JetBrains Mono', monospace",
    fontSize: 13,
    background: "transparent",
  },
  deleteBtn: {
    background: "transparent",
    border: "none",
    color: "#C7A593",
    cursor: "pointer",
    padding: 4,
    display: "flex",
  },
  totalBar: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "baseline",
    marginTop: 26,
    paddingTop: 16,
    borderTop: "2px solid #1F3A5F",
  },
  totalLabel: { fontFamily: "'JetBrains Mono', monospace", fontSize: 12, letterSpacing: "0.1em", color: "#1F3A5F" },
  totalValue: { fontSize: 26, fontWeight: 700, color: "#1F3A5F" },
  exportBtn: {
    display: "flex",
    alignItems: "center",
    gap: 8,
    marginTop: 20,
    background: "transparent",
    border: "1.5px solid #1F3A5F",
    color: "#1F3A5F",
    borderRadius: 7,
    padding: "10px 16px",
    fontSize: 13,
    fontWeight: 600,
    cursor: "pointer",
  },
  footnote: { marginTop: 28, fontSize: 12, color: "#A9A089", lineHeight: 1.6, maxWidth: 560 },
};
