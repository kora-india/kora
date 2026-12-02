"use client";

import { useState } from "react";
import { useQueryTab } from "@/hooks/use-query-state";
import { motion, AnimatePresence } from "framer-motion";
import {
  SlidersHorizontal,
  Table2,
  IndianRupee,
  FileText,
  History,
  Upload,
  Eye,
} from "lucide-react";
import { CollectionTab } from "./tabs/collection-tab";
import { PlanTab, type ConcessionRow } from "./tabs/plan-tab";
import { RulesTab } from "./tabs/rules-tab";
import { GeneratorTab } from "./tabs/generator-tab";
import { FeeSetupChecklist } from "./fee-setup-checklist";
import { ImportBalancesDialog } from "./import-balances-dialog";
import { ImportHistoryDialog } from "./import-history-dialog";

interface Props {
  sessions: any[];
  components: any[];
  structures: any[];
  classes: any[];
  students: any[];
  recentCharges: any[];
  transactions: any[];
  /** The current academic year's concessions. */
  concessions?: ConcessionRow[];
  school?: any;
  canEdit: boolean;
  /**
   * School admins set fees up, generate them, waive them and import earlier
   * records. `canEdit` only lets someone collect payments.
   */
  canManageSetup?: boolean;
}

export function FeesContent(props: Readonly<Props>) {
  const [activeTab, setActiveTab] = useQueryTab<string>({
    paramKey: "tab",
    validTabs: ["collect", "bills", "plan", "rules"],
    defaultTab: "collect",
  });
  const [importOpen, setImportOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);

  const TABS = [
    { id: "collect", label: "Collect", icon: IndianRupee },
    { id: "bills", label: "Bills", icon: FileText },
    { id: "plan", label: "Fee Plan", icon: Table2 },
    { id: "rules", label: "Rules", icon: SlidersHorizontal },
  ];

  return (
    <div className="p-6 space-y-6 w-full">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Fees</h1>
          <p className="text-muted-foreground mt-1">
            Collect fees, make monthly bills and set what each class pays.
          </p>
        </div>
        {props.canManageSetup && (
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setImportOpen(true)}
              className="flex items-center gap-2 h-9 px-4 bg-background border rounded-lg text-sm font-medium hover:bg-muted transition-colors"
            >
              <Upload className="w-4 h-4" />
              Import Balances
            </button>
            <button
              type="button"
              onClick={() => setHistoryOpen(true)}
              className="flex items-center gap-2 h-9 px-4 bg-background border rounded-lg text-sm font-medium hover:bg-muted transition-colors"
            >
              <History className="w-4 h-4" />
              Import Fee History
            </button>
          </div>
        )}
      </div>

      {props.canManageSetup && (
        <FeeSetupChecklist
          sessions={props.sessions}
          components={props.components}
          structures={props.structures}
          classes={props.classes}
          students={props.students}
          concessionCount={props.concessions?.length ?? 0}
          lateFeeOn={Boolean(props.school?.lateFeeEnabled)}
          onOpenTab={setActiveTab}
        />
      )}

      <div
        id="tour-fees-tabs"
        className="flex max-w-full space-x-1 overflow-x-auto p-1 bg-muted/50 rounded-xl w-fit border shadow-sm"
      >
        {TABS.map((tab) => {
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              id={`tour-fees-${tab.id}-tab`}
              onClick={() => setActiveTab(tab.id)}
              className={`relative flex shrink-0 items-center gap-2 whitespace-nowrap px-4 py-2 text-sm font-medium rounded-lg transition-colors z-10 ${
                isActive
                  ? "text-violet-700 dark:text-violet-300"
                  : "text-muted-foreground hover:text-foreground hover:bg-muted"
              }`}
            >
              <tab.icon className="w-4 h-4" />
              {tab.label}
              {isActive && (
                <motion.div
                  layoutId="activeTab"
                  className="absolute inset-0 bg-background rounded-lg shadow-sm -z-10"
                  transition={{ type: "spring", stiffness: 400, damping: 30 }}
                />
              )}
            </button>
          );
        })}
      </div>

      <div className="pt-2">
        <AnimatePresence mode="wait">
          <motion.div
            key={activeTab}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -10 }}
            transition={{ duration: 0.2 }}
          >
            {activeTab !== "collect" && !props.canManageSetup && (
              <p
                role="status"
                className="mb-4 flex items-center gap-2 rounded-xl border bg-muted/40 p-3 text-sm text-muted-foreground"
              >
                <Eye className="h-4 w-4 flex-shrink-0" aria-hidden />
                You can view this, but only a school admin can change it.
              </p>
            )}
            {activeTab === "collect" && <CollectionTab {...props} />}
            {activeTab === "bills" && (
              <GeneratorTab
                {...props}
                canEdit={Boolean(props.canManageSetup)}
              />
            )}
            {activeTab === "plan" && (
              <PlanTab {...props} canEdit={Boolean(props.canManageSetup)} />
            )}
            {activeTab === "rules" && (
              <RulesTab
                school={props.school}
                canEdit={Boolean(props.canManageSetup)}
              />
            )}
          </motion.div>
        </AnimatePresence>
      </div>

      {props.canManageSetup && (
        <>
          <ImportBalancesDialog
            open={importOpen}
            onOpenChange={setImportOpen}
          />
          <ImportHistoryDialog
            open={historyOpen}
            onOpenChange={setHistoryOpen}
          />
        </>
      )}
    </div>
  );
}
