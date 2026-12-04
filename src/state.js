export const MONTH_NAMES = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
export const STORAGE_KEY = "od_planner_saved_sessions_v1";

export const DEFAULT_STATE = {
  principal: "",
  tenureYears: "",
  startYear: "",
  startMonth: "",
  depositDay: "",
  emiDay: "",
  initialRate: "",
  autoCalcEmi: true,
  customEmi: "",
  roiResetMode: "keep_emi_adjust_tenure",
  roiResets: [],
  initialOdBalance: "",
  initialOdAccountingMode: "offset_only",
  deductInitialOdFromPrincipal: false,
  baseOdDeposit: "",
  odVariance: "",
  adhocDrag: "",
  odOffsetMode: "offset_interest",
  trancheSize: "",
  minOdBuffer: "",
  maxTranches: "",
  restructureMode: "reduce_emi",
  autoFullPayoff: false,
  overrides: {}
};

export function createFreshDefaultState() {
  return JSON.parse(JSON.stringify(DEFAULT_STATE));
}
