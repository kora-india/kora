import { readFile } from "node:fs/promises";
import path from "node:path";
import { ImageResponse } from "next/og";
import { SITE } from "@/lib/site";

/**
 * The picture shown when someone shares a Kora link (WhatsApp, LinkedIn,
 * X). Drawn at build time, so it costs nothing per request.
 */
export const alt = SITE.shareTitle;
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

const MODULES = ["Fees", "Attendance", "Exams", "Timetable", "Transport"];

const asset = (...parts: string[]) =>
  readFile(path.join(process.cwd(), ...parts));

export default async function OpenGraphImage() {
  const [bold, medium, icon] = await Promise.all([
    asset("assets", "og", "Geist-Bold.ttf"),
    asset("assets", "og", "Geist-Medium.ttf"),
    asset("public", "kora-icon.png"),
  ]);
  const iconSrc = `data:image/png;base64,${icon.toString("base64")}`;

  return new ImageResponse(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        padding: "64px 72px",
        backgroundColor: "#faf9ff",
        backgroundImage:
          "radial-gradient(circle at 92% 8%, #ede9fe 0%, rgba(237,233,254,0) 46%)",
        fontFamily: "Geist",
        color: "#020617",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 18 }}>
        {/* eslint-disable-next-line @next/next/no-img-element -- next/og renders plain img */}
        <img src={iconSrc} width={64} height={64} alt="" />
        <div
          style={{ fontSize: 44, fontWeight: 700, letterSpacing: "-0.02em" }}
        >
          Kora
        </div>
      </div>

      <div style={{ display: "flex", flexDirection: "column" }}>
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            fontSize: 76,
            fontWeight: 700,
            lineHeight: 1.04,
            letterSpacing: "-0.035em",
            maxWidth: 900,
          }}
        >
          <span>School management,&nbsp;</span>
          <span style={{ color: "#7c3aed" }}>made simple.</span>
        </div>
        <div
          style={{
            marginTop: 26,
            fontSize: 32,
            fontWeight: 500,
            color: "#475569",
            lineHeight: 1.35,
            maxWidth: 860,
          }}
        >
          Everything an Indian school runs on, in one place.
        </div>
        <div style={{ display: "flex", gap: 12, marginTop: 36 }}>
          {MODULES.map((name) => (
            <div
              key={name}
              style={{
                display: "flex",
                padding: "10px 22px",
                borderRadius: 999,
                border: "2px solid #ddd6fe",
                backgroundColor: "#ffffff",
                color: "#5b21b6",
                fontSize: 26,
                fontWeight: 500,
              }}
            >
              {name}
            </div>
          ))}
        </div>
      </div>

      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          fontSize: 26,
          fontWeight: 500,
          color: "#64748b",
        }}
      >
        <div style={{ display: "flex" }}>koraschools.in</div>
        <div
          style={{
            display: "flex",
            padding: "12px 26px",
            borderRadius: 14,
            backgroundColor: "#7c3aed",
            color: "#ffffff",
            fontWeight: 700,
          }}
        >
          Start free trial
        </div>
      </div>
    </div>,
    {
      ...size,
      fonts: [
        { name: "Geist", data: bold, weight: 700, style: "normal" },
        { name: "Geist", data: medium, weight: 500, style: "normal" },
      ],
    },
  );
}
