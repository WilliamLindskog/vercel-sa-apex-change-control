import type { CaseState, Outcome, SendBackTarget, SupplierChange } from "./case";
import { reviewOrder, type ReviewRole } from "./users";
import type { CaseCommand } from "@/workflows/supplier-change-case";

export function assignedActor(team: SupplierChange["team"], command: { type: string; role?: ReviewRole }) {
  const reviewers = { Technical: team.lab, Quality: team.quality, Regulatory: team.regulatory };
  return (command.type === "sign" || command.type === "sendBack") && command.role ? reviewers[command.role] : team.lead;
}

// A reviewer sends back one step: to the reviewer before them, or to the Product Manager from Technical.
export const sendBackTarget = (role: ReviewRole): SendBackTarget => reviewOrder[reviewOrder.indexOf(role) - 1] ?? "Product Manager";

// Prior snapshots remain in the durable stream. Current decisions must use the next successful check.
export function invalidateAssessment(state: CaseState): CaseState {
  return { ...state, assessment: null, routed: null, returned: null, signOffs: { Technical: null, Quality: null, Regulatory: null } };
}

// The case rules. The case workflow runs every command through this before accepting it, so no client or
// API shortcut can skip them. Kept free of workflow imports so it can be tested on its own.
export function rejectionFor(state: CaseState, command: CaseCommand): string | null {
  if ((command.type === "route" || command.type === "sign" || command.type === "sendBack") && command.version !== undefined &&
      (command.version !== state.version || command.runId !== state.runId)) return "the case changed; review the latest evidence";
  const uncertain = state.assessment?.assessment.findings.some(f => f.disposition === "uncertain") ?? false;
  switch (command.type) {
    case "assess":
      if (state.assessing) return "an impact check is already running";
      // A sent plan can be reopened: new data after the plan went out means checking again. The workflow
      // clears the sign-offs and the sent plan, so everyone re-confirms against the new evidence.
      return null;
    case "sign": {
      if (!state.assessment) return `the ${command.role} assessment cannot be signed before the impact check`;
      if (state.signOffs[command.role]) return `the ${command.role} assessment is already signed off`;
      // Strict order: Technical, then Quality, then Regulatory. Each builds on the one before.
      const before = reviewOrder[reviewOrder.indexOf(command.role) - 1];
      if (before && !state.signOffs[before]) return `the ${before} assessment must be signed off first`;
      if (state.returned?.to === "Product Manager") return "the case was sent back to the Product Manager; the impact check must be run again first";
      if (command.role === "Regulatory" && uncertain) return "the Regulatory assessment cannot be signed while a record is missing";
      return null;
    }
    case "sendBack": {
      // Only the reviewer whose turn it is can send back, and only one step: the case can't skip anyone.
      if (!state.assessment) return "there is nothing to send back before the impact check";
      if (state.routed) return "the plan has already been sent; reopen it with a new impact check instead";
      if (state.signOffs[command.role]) return `the ${command.role} assessment is already signed off`;
      const before = reviewOrder[reviewOrder.indexOf(command.role) - 1];
      if (before && !state.signOffs[before]) return `it is not the ${command.role} assessment's turn yet`;
      if (state.returned?.to === "Product Manager") return "the case is already back with the Product Manager";
      return null;
    }
    case "route":
      if (!state.assessment) return "a completed impact check is required";
      if (state.routed) return "the plan has already been routed";
      if (uncertain) return "a record is missing, so nothing can be routed";
      if (reviewOrder.some(review => !state.signOffs[review])) return "all three assessments must be signed off before routing";
      return null;
    default:
      return null;
  }
}

// The most outcomes a case remembers. The browser looks for its own request within seconds, so a short list is enough.
const MAX_OUTCOMES = 20;
type Acting = Exclude<CaseCommand, { type: "close" }>;
const actorOf = (command: Acting) => command.actor;
const remember = (state: CaseState, outcome: Outcome): Outcome[] => [...(state.outcomes ?? []), outcome].slice(-MAX_OUTCOMES);

// A rejected action is recorded (history line and outcome) but changes nothing else. In particular the
// version stays the same: the case didn't change, so other people's open pages are still current.
export function recordRejection(state: CaseState, command: Acting, reason: string): CaseState {
  const by = actorOf(command);
  return {
    ...state,
    log: [...state.log, { at: command.at, text: `Rejected: ${reason}`, by, kind: "rejected" }],
    outcomes: command.requestId ? remember(state, { requestId: command.requestId, action: command.type, accepted: false, reason, by, at: command.at }) : state.outcomes,
  };
}

// An accepted action: remembered by its request ID, so the person who sent it knows it went through.
export function recordAcceptance(state: CaseState, command: Acting): CaseState {
  if (!command.requestId) return state;
  return { ...state, outcomes: remember(state, { requestId: command.requestId, action: command.type, accepted: true, by: actorOf(command), at: command.at }) };
}
