import { ArrowRight, CloudRain, ScanLine, Sun } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { fmt } from "@/lib/format";

// A container drawn as a tank whose fill height is the backend's level percentage.
function Tank({ label, note, pct, cm, offline }) {
  const fill = offline || pct == null || pct < 0 ? 0 : Math.min(pct, 100);
  return (
    <div
      className={`flex flex-col items-center gap-2 ${offline ? "opacity-40" : ""}`}
    >
      <div className="relative h-40 w-24 overflow-hidden rounded-b-lg border-2 border-t-0 border-slate-400 bg-white">
        <div
          className="absolute bottom-0 w-full bg-blue-400/70 transition-all duration-700"
          style={{ height: `${fill}%` }}
        />
        <span className="absolute inset-x-0 top-2 text-center text-lg font-bold text-slate-800">
          {offline ? "–" : fmt(pct, "%", 0)}
        </span>
      </div>
      <div className="text-center">
        <p className="font-semibold">{label}</p>
        <p className="text-xs text-slate-500">{note}</p>
        <p className="text-sm">{offline ? "Offline" : fmt(cm, "cm")}</p>
      </div>
    </div>
  );
}

// Share of Zone 1 containers above the flood level, as counted by the backend (eval.zone1_over).
function ZoneOverBar({ over, offline, thresholds }) {
  const show = !offline && over;
  const width = show ? Math.min(over.pct, 100) : 0;
  return (
    <div className="mt-3 space-y-1">
      <div className="flex justify-between gap-4 text-xs">
        <span className="text-slate-600">Containers above flood level</span>
        <span data-testid="zone1-over-text" className="font-semibold">
          {show ? `${over.count} of ${over.total} (${over.pct}%)` : "–"}
        </span>
      </div>
      <div className="h-3 w-full overflow-hidden rounded-full bg-slate-200">
        <div
          data-testid="zone1-over-fill"
          className={`h-full rounded-full transition-all duration-700 ${width > 0 ? "bg-red-500" : "bg-slate-400"}`}
          style={{ width: `${width}%` }}
        />
      </div>
      {thresholds && (
        <p className="text-xs text-slate-500">
          flood level ≥ {thresholds.flood_level_pct}%
        </p>
      )}
    </div>
  );
}

export default function ZonePanel({ live, thresholds }) {
  const z1 = live?.zone1;
  const z2 = live?.zone2;
  const z1Offline = !z1 || live?.status?.zone1 === "offline";
  const z2Offline = !z2 || live?.status?.zone2 === "offline";
  const diff = live?.eval?.level_diff_cm;
  // Not fmt(): the A − B difference can be negative.
  const diffText = diff == null ? "–" : `${diff.toFixed(1)} cm`;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Drainage zones</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-wrap items-end justify-around gap-6">
        <div className="rounded-lg border border-dashed border-red-300 p-4">
          <p className="mb-3 text-sm font-medium text-red-700">
            Zone 1 — high flood zone
          </p>
          <div className="flex gap-6">
            <Tank
              label="Container C"
              note="flood zone"
              pct={z1?.levelC_pct}
              cm={z1?.levelC_cm}
              offline={z1Offline}
            />
            <Tank
              label="Container A"
              note="upstream drain"
              pct={z1?.levelA_pct}
              cm={z1?.levelA_cm}
              offline={z1Offline}
            />
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <Badge variant={z1?.rain ? "default" : "outline"}>
              {z1?.rain ? <CloudRain /> : <Sun />}{" "}
              {z1?.rain ? "Raining" : "Dry"}
            </Badge>
            <Badge variant={z1?.ir_blocked ? "destructive" : "outline"}>
              <ScanLine /> IR: {z1?.ir_blocked ? "debris detected" : "clear"}
            </Badge>
          </div>
          <ZoneOverBar
            over={live?.eval?.zone1_over}
            offline={z1Offline}
            thresholds={thresholds}
          />
        </div>

        <div className="flex flex-col items-center gap-1 pb-16 text-sm text-slate-600">
          <ArrowRight className="size-8 text-slate-400" />
          <span>pipe A → B</span>
          <span className="font-semibold text-slate-800">
            A − B: {diffText}
          </span>
          {thresholds && (
            <span className="text-xs">
              alert at ≥ {thresholds.blockage_diff_cm} cm
            </span>
          )}
        </div>

        <div className="rounded-lg border border-dashed border-blue-300 p-4">
          <p className="mb-3 text-sm font-medium text-blue-700">
            Zone 2 — downstream
          </p>
          <Tank
            label="Container B"
            note="downstream drain"
            pct={z2?.levelB_pct}
            cm={z2?.levelB_cm}
            offline={z2Offline}
          />
        </div>
      </CardContent>
    </Card>
  );
}
