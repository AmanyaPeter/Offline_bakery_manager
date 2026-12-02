import React, {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { createRoot } from "react-dom/client";
import {
  BrowserRouter,
  Link,
  useNavigate,
  useLocation,
} from "react-router-dom";
import { db, type Outgoing } from "./db";
import { googleCallbackPath, supabase, rpc, transport } from "./api";
import { Synchronizer } from "./sync";
import {
  report,
  activeFacts,
  parseQuantity,
  ugx,
  displayTime,
  businessDate,
  type Identity,
  type BusinessEvent,
  type EventType,
  type Ingredient,
  type Location,
  type Role,
} from "./domain";
import { canAccessPage, canRecord } from "./permissions";
import { nextGuidePage, StageInstructions, WorkflowGuide } from "./workflow";
import { Icon } from "./material";
import { Inventory, OperationsLinks, ProductionOverview } from "./operations";
import { OwnerOverview, type OwnerOverviewData } from "./owner-overview";
import "./theme-colors.css";
import "./style.css";
const sync = new Synchronizer(db, transport);
const ProductionForm = lazy(() => import("./production"));
const titles: Record<EventType, string> = {
  production: "Record Production",
  transfer: "Give Bread to Seller",
  receipt: "Received Bread",
  return: "Return Bread",
  sale: "Sold Bread",
  payment: "Receive Payment",
  bread_count: "Count Bread Left",
  damage: "Damaged Bread",
  bread_adjustment: "Adjust Bread",
  purchase: "Bought Ingredients",
  ingredient_count: "Count Ingredients Left",
  ingredient_adjustment: "Classify Ingredient Difference",
  expense: "Expenses",
  resolution: "Resolve a Difference",
  reversal: "Correct a Record",
};
const operationsLinks = [
  ["/sale", "Record Sale", "sale"],
  ["/transfer", "Give Bread to Seller", "transfer"],
  ["/receipts", "Confirm Returned Bread", "receipt"],
  ["/expense", "Record Expense", "expense"],
  ["/payment", "Receive Payment", "payment"],
  ["/records", "Bakery Records", "records"],
] as const;

function errorText(e: unknown) {
  if (e instanceof Error) {
    if (e.name === "ZodError")
      return "Check the form. Check the quantities, amounts, and required fields.";
    return e.message;
  }
  return "Something went wrong. Your unsaved form is still here.";
}
function download(name: string, value: unknown) {
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(value, null, 2)], { type: "application/json" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function App() {
  const [darkTheme, setDarkTheme] = useState(
    () => localStorage.getItem("bakery-theme") === "dark",
  );
  useEffect(() => {
    const theme = darkTheme ? "dark" : "light";
    const root = document.documentElement;
    root.dataset.theme = theme;
    localStorage.setItem("bakery-theme", theme);
    const surface = getComputedStyle(root)
      .getPropertyValue("--md-sys-color-surface-container-lowest")
      .trim();
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute("content", surface);
  }, [darkTheme]);
  const [identity, setIdentity] = useState<Identity | null>(null),
    [ready, setReady] = useState(false),
    [online, setOnline] = useState(navigator.onLine),
    [authenticatedUserId, setAuthenticatedUserId] = useState<string | null>(
      null,
    ),
    [checkingAccount, setCheckingAccount] = useState(
      () => window.location.pathname === googleCallbackPath && !!supabase,
    ),
    [records, setRecords] = useState<BusinessEvent[]>([]),
    [outbox, setOutbox] = useState<Outgoing[]>([]),
    [ingredients, setIngredients] = useState<Ingredient[]>([]),
    [locations, setLocations] = useState<Location[]>([]),
    [message, setMessage] = useState(""),
    [error, setError] = useState(""),
    [syncing, setSyncing] = useState(false),
    [syncError, setSyncError] = useState(""),
    [lastSync, setLastSync] = useState<string>();
  const runningSync = useRef(false);
  const authenticated = authenticatedUserId !== null;
  const navigate = useNavigate();
  const authNavigate = useRef(navigate);
  useEffect(() => {
    authNavigate.current = navigate;
  }, [navigate]);
  const location = useLocation();
  const path = location.pathname.slice(1) || "home";
  const previousPath = useRef(path);
  useEffect(() => {
    if (path === previousPath.current) return;
    previousPath.current = path;
    if (location.hash) {
      document.getElementById(location.hash.slice(1))?.scrollIntoView();
      return;
    }
    const heading = document.querySelector<HTMLElement>("main h1");
    heading?.setAttribute("tabindex", "-1");
    heading?.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }, [path, location.hash]);
  const search = new URLSearchParams(location.search);
  const guidePage = path === "home" ? search.get("guide") : null;
  const guided = search.get("guided") === "1";
  const reportDate = useRef("");
  useEffect(() => {
    if (path === "home" || path === "batches") {
      reportDate.current =
        new URLSearchParams(location.search).get("date") ?? "";
    }
  }, [path, location.search]);
  const selectedDate =
    path === "home" || path === "batches"
      ? (search.get("date") ?? "")
      : reportDate.current;
  const dateQuery = selectedDate
    ? "?date=" + encodeURIComponent(selectedDate)
    : "";
  const refresh = useCallback(async (i: Identity) => {
    setRecords(await db.visible(i));
    setOutbox(
      (await db.outbox.toArray()).filter(
        (x) =>
          x.event.user_id === i.user_id && x.event.bakery_id === i.bakery_id,
      ),
    );
    setIngredients(
      (await db.get<Ingredient[]>("ingredients:" + i.bakery_id)) || [],
    );
    setLocations((await db.get<Location[]>("locations:" + i.bakery_id)) || []);
    setLastSync(await db.get<string>("lastSync:" + i.user_id));
    setSyncError(
      (await db.get<{ message: string }>("syncError:" + i.user_id))?.message ??
        "",
    );
  }, []);
  const loadProfile = useCallback(
    async (userId: string) => {
      if (!supabase) return null;
      const { data, error } = await supabase
        .from("profiles")
        .select("*")
        .eq("user_id", userId)
        .maybeSingle();
      if (error) throw error;
      if (!data) return null;
      const i = data as Identity;
      const old = await db.get<Identity>("identity");
      if (
        old?.user_id === i.user_id &&
        (old.role !== i.role || old.location_id !== i.location_id)
      )
        await db.set("cursor:" + i.user_id, 0);
      const [ings, locs, settings] = await Promise.all([
        supabase.from("ingredients").select("*"),
        supabase.from("stock_locations").select("*"),
        supabase.from("bakery_settings").select("default_price").single(),
      ]);
      if (settings.data)
        await db.set("price:" + i.bakery_id, settings.data.default_price);
      if (ings.error || locs.error)
        throw new Error("Could not refresh bakery settings. Try Sync again.");
      await db.set("ingredients:" + i.bakery_id, ings.data);
      await db.set("locations:" + i.bakery_id, locs.data);
      await refresh(i);
      await db.set("identity", i);
      setIdentity(i);
      return i;
    },
    [refresh],
  );
  const identityUserId = identity?.user_id;
  const runSync = useCallback(
    async (force = false) => {
      if (
        runningSync.current ||
        !identityUserId ||
        identityUserId !== authenticatedUserId ||
        !online ||
        !navigator.onLine
      )
        return;
      runningSync.current = true;
      setSyncing(true);
      try {
        const i = await loadProfile(authenticatedUserId);
        if (!i)
          throw new Error(
            "Your bakery access could not be verified. Sign in again.",
          );
        await sync.run(i, force);
        await refresh(i);
      } catch (e) {
        setSyncError(errorText(e));
      } finally {
        runningSync.current = false;
        setSyncing(false);
      }
    },
    [identityUserId, authenticatedUserId, online, loadProfile, refresh],
  );
  useEffect(() => {
    void (async () => {
      try {
        const cached = await db.get<Identity>("identity");
        if (cached) {
          setIdentity(cached);
          await refresh(cached);
        }
      } catch (e) {
        setError("This phone could not open its records: " + errorText(e));
      } finally {
        setReady(true);
      }
    })();
    const update = () => setOnline(navigator.onLine);
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, [refresh]);
  useEffect(() => {
    if (!ready || !supabase) return;
    let checkedUserId: string | undefined;
    let active = true;
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      const returningFromGoogle =
        window.location.pathname === googleCallbackPath;
      if (!session) {
        checkedUserId = undefined;
        setAuthenticatedUserId(null);
        setCheckingAccount(false);
        if (event === "INITIAL_SESSION" && returningFromGoogle) {
          setError(
            "Google sign-in didn’t finish. Choose Continue with Google to try again.",
          );
          authNavigate.current("/account", { replace: true });
        }
        return;
      }

      const userId = session.user.id;
      if (checkedUserId === userId) return;
      checkedUserId = userId;
      setCheckingAccount(true);
      setAuthenticatedUserId(null);
      setError("");
      // Auth listeners run under the SDK lock. Read the profile after it releases.
      setTimeout(async () => {
        if (!active || checkedUserId !== userId) return;
        try {
          const cached = await db.get<Identity>("identity");
          if (cached && cached.user_id !== userId) {
            setIdentity(null);
            setRecords([]);
            setOutbox([]);
            setIngredients([]);
            setLocations([]);
            await db.meta.delete("identity");
          }
          const profile = await loadProfile(userId);
          if (!active || checkedUserId !== userId) return;
          if (!profile) {
            setIdentity(null);
            await db.meta.delete("identity");
          }
          setAuthenticatedUserId(userId);
          authNavigate.current(profile ? "/home" : "/account", {
            replace: returningFromGoogle,
          });
        } catch (e) {
          if (!active || checkedUserId !== userId) return;
          checkedUserId = undefined;
          setError("Could not open your account. " + errorText(e));
          authNavigate.current("/account", { replace: returningFromGoogle });
        } finally {
          if (active && (!checkedUserId || checkedUserId === userId))
            setCheckingAccount(false);
        }
      }, 0);
    });
    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, [ready, loadProfile]);
  useEffect(() => {
    void runSync();
    const timer = setInterval(() => void runSync(), 30000);
    const resume = () => {
      if (document.visibilityState === "visible") void runSync();
    };
    document.addEventListener("visibilitychange", resume);
    window.addEventListener("focus", resume);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", resume);
      window.removeEventListener("focus", resume);
    };
  }, [runSync]);
  const totals = useMemo(() => report(records), [records]),
    pending = outbox.filter((x) => x.status === "pending"),
    rejected = outbox.filter((x) => x.status === "rejected");
  async function save(type: EventType, payload: unknown, effective: string) {
    if (!identity || !canRecord(identity.role, type))
      throw new Error("Your role cannot record this action.");
    setError("");
    await db.save(identity, type, payload, effective);
    setMessage("Saved on this phone.");
    const next = guided ? nextGuidePage(type) : undefined;
    navigate(
      next
        ? "/home?guide=" + next
        : type === "production"
          ? "/batches?date=" + businessDate(effective)
          : "/home" + dateQuery,
    );
    try {
      await refresh(identity);
    } catch {
      setError("The record is saved. Reload the app to refresh your records.");
    }
    void runSync(true);
  }
  async function exportRecords() {
    download(
      "bakery-recovery-" + new Date().toISOString().slice(0, 10) + ".json",
      {
        version: 1,
        identity,
        records: await db.records.toArray(),
        outbox: await db.outbox.toArray(),
        exported_at: new Date().toISOString(),
      },
    );
    setMessage("Recovery file downloaded. Keep it somewhere safe.");
  }
  const seller = identity?.role === "seller";
  const navigation = seller
    ? ([
        ["/home", "Register", "home", path === "home"],
        ["/sale", "Sales", "sale", path === "sale"],
        [
          "/balance",
          "Stock",
          "balance",
          ["balance", "bread_count", "damage", "return", "receipt"].includes(
            path,
          ),
        ],
        [
          "/records",
          "Records",
          "records",
          ["records", "payment"].includes(path),
        ],
      ] as const)
    : ([
        ["/home" + dateQuery, "Overview", "home", path === "home"],
        [
          "/batches" + dateQuery,
          "Production",
          "production",
          ["batches", "production"].includes(path),
        ],
        [
          "/inventory",
          "Inventory",
          "balance",
          [
            "inventory",
            "balance",
            "bread_count",
            "damage",
            "purchase",
            "ingredient_count",
            "ingredient_adjustment",
            "bread_adjustment",
          ].includes(path),
        ],
        ["/reports", "Reports", "reports", path === "reports"],
      ] as const);
  if (!ready || checkingAccount)
    return (
      <main>
        <h1>
          {checkingAccount ? "Opening your account…" : "Opening your records…"}
        </h1>
      </main>
    );
  return (
    <div className={identity ? "pos-shell" : "guest-shell"}>
      <a className="skip-link" href="#main-content">
        Skip to content
      </a>
      <header className="pos-header">
        <Link
          className="brand"
          to={identity ? "/home" + dateQuery : "/account"}
        >
          <span>
            <strong>Bakery Manager</strong>
            {identity?.name && <small>{identity.name}</small>}
          </span>
        </Link>
        {identity && (
          <nav className="app-bar-actions" aria-label="Settings and backup">
            <Link
              to="/backup"
              aria-label="Backup"
              aria-current={path === "backup" ? "page" : undefined}
            >
              <Icon
                name={
                  !online
                    ? "offline"
                    : syncError || rejected.length
                      ? "warning"
                      : lastSync && !pending.length && !syncing
                        ? "backup"
                        : "sync"
                }
              />
            </Link>
            <Link
              to="/account"
              aria-label="Account"
              aria-current={path === "account" ? "page" : undefined}
            >
              <Icon name="account" />
            </Link>
          </nav>
        )}
      </header>
      {identity && (
        <nav className="pos-navigation" aria-label="Main navigation">
          {navigation.filter(([to]) => canAccessPage(identity.role, to)).map(([to, title, icon, current]) => (
            <Link
              key={title}
              to={to}
              aria-current={current ? "page" : undefined}
            >
              <span className="nav-icon">
                <Icon name={icon} />
              </span>
              <span>{title}</span>
            </Link>
          ))}
        </nav>
      )}
      <main id="main-content" tabIndex={-1}>
        {identity && (
          <aside className="status" aria-label="Backup status">
            <div className="status-details" aria-live="polite">
              <span>
                <Icon name={online ? "sync" : "offline"} />
                {online ? "Online" : "Offline · you can keep working"}
              </span>
              {syncing && <span>Backing up…</span>}
              {lastSync &&
                online &&
                authenticated &&
                !syncing &&
                pending.length === 0 &&
                rejected.length === 0 &&
                !syncError && <span className="sync-complete">Up to date</span>}
              {pending.length > 0 && (
                <span>{pending.length} waiting for backup</span>
              )}
              {rejected.length > 0 && (
                <Link to="/records?status=rejected">
                  {rejected.length} need attention
                </Link>
              )}
              {syncError && <Link to="/backup">Backup needs attention</Link>}
              {online && !authenticated && path !== "account" && (
                <Link to="/account">Sign in to back up</Link>
              )}
            </div>
            {online && authenticated && (
              <button
                type="button"
                className="text sync-button"
                disabled={syncing}
                onClick={() => void runSync(true)}
              >
                Sync now
              </button>
            )}
          </aside>
        )}
        {message && (
          <div className="notice">
            <span role="status">{message}</span>
            <button
              type="button"
              className="text"
              onClick={() => setMessage("")}
            >
              Dismiss
            </button>
          </div>
        )}
        {error && (
          <div className="error">
            <span role="alert">{error}</span>
            <button type="button" className="text" onClick={() => setError("")}>
              Dismiss
            </button>
          </div>
        )}
        {identity && path === "account" && (
          <label className="check-option theme-option">
            <input
              type="checkbox"
              checked={darkTheme}
              onChange={(event) => setDarkTheme(event.target.checked)}
            />
            Dark appearance
          </label>
        )}
        {identity && path === "account" && (
          <OperationsLinks
            label="Owner settings"
            role={identity.role}
            links={[["/admin", "Bakery settings and sellers", "settings"]]}
          />
        )}
        {!identity ||
        path === "account" ||
        location.pathname === googleCallbackPath ? (
          <Account
            authenticated={authenticated}
            onReady={async () => {
              if (
                !authenticatedUserId ||
                !(await loadProfile(authenticatedUserId))
              )
                throw new Error(
                  "Could not open your bakery. Try signing in again.",
                );
              navigate("/home");
            }}
            onError={setError}
            hasIdentity={!!identity}
          />
        ) : !canAccessPage(identity.role, path) ? (
          <>
            <h1>Page unavailable for your role</h1>
            <Link to="/home">{seller ? "Back to your register" : "Back to overview"}</Link>
          </>
        ) : (
          <>
            {path === "home" && (
              <>
                <div className="page-heading">
                  <h1>{seller ? "Sales register" : "Overview"}</h1>
                  <Link
                    className="text"
                    to={
                      "/home?guide=start" +
                      (dateQuery ? "&" + dateQuery.slice(1) : "")
                    }
                    aria-label="Open step-by-step guide"
                  >
                    <Icon name="help" /> Guide
                  </Link>
                </div>
                {guidePage !== null && (
                  <WorkflowGuide
                    key={identity.role + ":" + guidePage}
                    role={identity.role}
                    requestedPage={guidePage}
                    onClose={() =>
                      navigate("/home" + dateQuery, { replace: true })
                    }
                  />
                )}
                {seller ? (
                  <>
                    <dl className="production-summary">
                      <div>
                        <dt>Bread at your location</dt>
                        <dd>
                          {totals.stock[identity.location_id] || 0} loaves
                        </dd>
                      </div>
                    </dl>
                    <nav className="actions" aria-label="Bakery actions">
                      <Link className="button primary-action" to="/sale">
                        <Icon name="sale" />
                        {titles.sale}
                      </Link>
                      <Link className="button secondary" to="/receipt">
                        <Icon name="receipt" />
                        {titles.receipt}
                      </Link>
                    </nav>
                    <OperationsLinks
                      label="Seller operations"
                      role={identity.role}
                      links={[
                        ["/return", titles.return, "return"],
                        ["/payment", titles.payment, "payment"],
                        ["/balance", "Bread Left", "balance"],
                      ]}
                    />
                  </>
                ) : (
                  <>
                    <ProductionOverview records={records} totals={totals} />
                    {totals.discrepancies.length > 0 && (
                      <p className="warning">
                        <Icon name="warning" />{" "}
                        <Link to="/reports#differences">
                          Review stock and transfer differences (
                          {totals.discrepancies.length})
                        </Link>
                      </p>
                    )}
                    <h2>Other operations</h2>
                    <OperationsLinks
                      label="Bakery operations"
                      role={identity.role}
                      links={operationsLinks}
                    />
                  </>
                )}
                <details className="register-panel">
                  <summary>Money summary</summary>
                  <dl className="money-card">
                    <div>
                      <dt>Money collected</dt>
                      <dd>{ugx(totals.cash)}</dd>
                    </div>
                    <div>
                      <dt>Customer credit outstanding</dt>
                      <dd>{ugx(totals.debt)}</dd>
                    </div>
                  </dl>
                </details>
              </>
            )}
            {path === "batches" && (
              <ProductionOverview records={records} totals={totals} history />
            )}
            {path === "inventory" && (
              <Inventory
                ingredients={ingredients}
                totals={totals}
                role={identity.role}
              />
            )}
            {path === "production" && (
              <Suspense fallback={<p role="status">Opening production…</p>}>
                <ProductionForm
                  day={search.get("date")}
                  guided={guided}
                  identity={identity}
                  ingredients={ingredients}
                  records={records}
                  save={(payload, effective) =>
                    save("production", payload, effective)
                  }
                />
              </Suspense>
            )}
            {path !== "production" && Object.hasOwn(titles, path) && (
                <RecordForm
                  key={path}
                  type={path as EventType}
                  records={records}
                  ingredients={ingredients}
                  locations={locations}
                  identity={identity}
                  save={save}
                  guided={guided}
                />
              )}
            {path === "receipts" && (
              <RecordForm
                type="receipt"
                records={records}
                ingredients={ingredients}
                locations={locations}
                identity={identity}
                save={save}
              />
            )}
            {path === "balance" && (
              <>
                <h1>Bread Left</h1>
                <div className="summary">
                  <strong>
                    {totals.stock[identity.location_id] || 0} loaves
                  </strong>
                  <p>Expected from your records. Count the bread to check.</p>
                </div>
                <Link className="button" to="/bread_count">
                  Count Bread Left
                </Link>
                <Link className="block" to="/damage">
                  Record Damaged Bread
                </Link>
              </>
            )}
            {path === "records" && (
              <RecordsPage
                key={location.search}
                initialType={search.get("type") ?? ""}
                initialStatus={search.get("status") ?? ""}
                records={records}
                rejected={rejected}
                totals={totals}
                ingredients={ingredients}
                role={identity.role}
              />
            )}
            {path === "reports" && (
              <Reports
                records={records}
                locations={locations}
                ingredients={ingredients}
                pending={pending.length}
              />
            )}
            {path === "backup" && (
              <>
                <h1>Keep your records safe</h1>
                {lastSync && (
                  <p>Last successful sync {displayTime(lastSync)}</p>
                )}
                {syncError && (
                  <p className="warning" role="status">
                    <Icon name="warning" /> Backup paused. {syncError}
                  </p>
                )}
                {rejected.length > 0 && (
                  <p>
                    <Link to="/records?status=rejected">
                      Review {rejected.length} rejected records
                    </Link>
                  </p>
                )}
                <p>
                  {pending.length} records have not reached the server. Keep
                  this phone safe until they are backed up.
                </p>
                <p>
                  Browser or phone cleanup can erase local records, even when
                  persistent storage is allowed. Do not clear app data or
                  uninstall while backup is pending.
                </p>
                <button
                  type="button"
                  onClick={() =>
                    void navigator.storage
                      ?.persist()
                      .then((ok) =>
                        setMessage(
                          ok
                            ? "Persistent storage allowed. Keep backing up regularly."
                            : "Storage could still be cleared. Back up and export regularly.",
                        ),
                      )
                  }
                >
                  Protect phone storage
                </button>
                <button
                  type="button"
                  className="secondary"
                  onClick={() => void exportRecords()}
                >
                  Download recovery file
                </button>
                <label>
                  Restore recovery file
                  <input
                    type="file"
                    accept="application/json"
                    onChange={async (e) => {
                      try {
                        const file = e.target.files?.[0];
                        if (!file) return;
                        const { restore } = await import("./recovery");
                        const result = await restore(
                          db,
                          identity,
                          await file.text(),
                        );
                        await refresh(identity);
                        setMessage(
                          "Restored " +
                            result +
                            " records. Sign in and sync to verify backup.",
                        );
                      } catch (err) {
                        setError(errorText(err));
                      }
                    }}
                  />
                </label>
                <p>
                  Recovery files contain customer and business details. Store
                  them privately. Restore only a file from your own account.
                </p>
              </>
            )}
            {path === "admin" && (
              <Admin
                locations={locations}
                onError={setError}
                onMessage={setMessage}
                refresh={async () =>
                  authenticatedUserId && loadProfile(authenticatedUserId)
                }
                guided={guided}
              />
            )}
          </>
        )}
      </main>
    </div>
  );
}
function RecordsPage({
  initialType,
  initialStatus,
  records,
  rejected,
  totals,
  ingredients,
  role,
}: {
  initialType: string;
  initialStatus: string;
  records: BusinessEvent[];
  rejected: Outgoing[];
  totals: ReturnType<typeof report>;
  ingredients: Ingredient[];
  role: Role;
}) {
  const visibleTypes = new Set([
    ...records.map((record) => record.event_type),
    ...rejected.map(({ event }) => event.event_type),
  ]);
  const recordTypes = (Object.keys(titles) as EventType[]).filter(
    (type) => canRecord(role, type) || visibleTypes.has(type),
  );
  const [requestedType, setTypeFilter] = useState(initialType);
  const typeFilter = recordTypes.find((type) => type === requestedType) ?? "";
  const [status, setStatus] = useState(
    ["pending", "synced", "rejected"].includes(initialStatus)
      ? initialStatus
      : "",
  );
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(30);
  const search = query.trim().toLocaleLowerCase();
  function matches(event: BusinessEvent) {
    return (
      (!typeFilter || event.event_type === typeFilter) &&
      (!search ||
        [
          titles[event.event_type],
          event.payload.notes,
          event.payload.customer,
          event.payload.supplier,
          event.entity_id,
        ].some(
          (value) =>
            typeof value === "string" &&
            value.toLocaleLowerCase().includes(search),
        ))
    );
  }
  const filtered =
    status === "rejected"
      ? []
      : records
          .filter(
            (event) =>
              matches(event) &&
              (status === "" ||
                Boolean(event.server_seq) === (status === "synced")),
          )
          .reverse();
  const filteredRejected =
    status === "" || status === "rejected"
      ? rejected.filter((item) => matches(item.event))
      : [];
  const shownRejected = filteredRejected.slice(0, limit);
  return (
    <>
      <h1>{role === "seller" ? "My Records" : "Bakery Records"}</h1>
      <nav className="links" aria-label="Record actions">
        {([
          ["payment", "Receive Payment"],
          ["bread_count", "Count Bread"],
          ["damage", "Damaged Bread"],
          ["reversal", "Correct a Record"],
          ["resolution", "Resolve a Difference"],
          ["bread_adjustment", "Adjust Bread"],
          ["ingredient_adjustment", "Classify Ingredient Difference"],
        ] as const)
          .filter(([type]) => canRecord(role, type))
          .map(([type, title]) => <Link key={type} to={`/${type}`}>{title}</Link>)}
      </nav>
      <div className="record-filters">
        <label>
          Search records
          <input
            type="search"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setLimit(30);
            }}
          />
        </label>
        <label>
          Record type
          <select
            value={typeFilter}
            onChange={(event) => {
              setTypeFilter(event.target.value);
              setLimit(30);
            }}
          >
            <option value="">All types</option>
            {recordTypes.map((value) => (
              <option key={value} value={value}>
                {titles[value]}
              </option>
            ))}
          </select>
        </label>
        <label>
          Backup status
          <select
            value={status}
            onChange={(event) => {
              setStatus(event.target.value);
              setLimit(30);
            }}
          >
            <option value="">All statuses</option>
            <option value="pending">Waiting for backup</option>
            <option value="synced">Backed up</option>
            <option value="rejected">Needs correction</option>
          </select>
        </label>
      </div>
      {shownRejected.map((x) => (
        <article className="error" key={x.event_id}>
          <strong>Needs correction: {titles[x.event.event_type]}</strong>
          <p>{x.error}</p>
          <p>
            {displayTime(x.event.effective_at)} · {x.event_id.slice(0, 8)}
          </p>
          <p>
            This record is kept on the phone and excluded from totals. Contact
            the owner before entering a corrected record.
          </p>
        </article>
      ))}
      {filtered.slice(0, Math.max(0, limit - shownRejected.length)).map((e) => (
        <article key={e.event_id}>
          <strong>{titles[e.event_type]}</strong>
          <p>
            {displayTime(e.effective_at)} · {e.entity_id.slice(0, 8)}
          </p>
          <p>
            {e.payload.quantity !== undefined
              ? e.event_type.startsWith("ingredient_")
                ? String(
                    e.payload.quantity /
                      (ingredients.find((i) => i.id === e.payload.ingredient_id)
                        ?.scale || 1),
                  ) +
                  " " +
                  (ingredients.find((i) => i.id === e.payload.ingredient_id)
                    ?.unit || "") +
                  " "
                : e.payload.quantity + " loaves "
              : ""}
            {e.event_type === "sale"
              ? ugx(e.payload.quantity * e.payload.unit_price)
              : ""}
            {e.payload.amount ? ugx(e.payload.amount) : ""}
          </p>
          {e.event_type === "production" && (
            <>
              <p>
                {totals.batchCosts[e.event_id]
                  ? `Estimated batch cost ${ugx(totals.batchCosts[e.event_id]!.total)} · ${ugx(totals.batchCosts[e.event_id]!.perLoaf)} per loaf`
                  : "Batch cost unavailable. Check ingredient quantities and purchase history."}
              </p>
              <ul>
                {e.payload.inputs?.map(
                  (item: { ingredient_id: string; quantity: number }) => {
                    const config = ingredients.find(
                      (i) => i.id === item.ingredient_id,
                    );
                    return (
                      <li key={item.ingredient_id}>
                        {config?.name || "Ingredient"}:{" "}
                        {item.quantity / (config?.scale || 1)} {config?.unit}
                      </li>
                    );
                  },
                )}
                {e.payload.baking_cost > 0 && (
                  <li>Other baking costs: {ugx(e.payload.baking_cost)}</li>
                )}
              </ul>
            </>
          )}
          {e.event_type === "purchase" && (
            <ul>
              {e.payload.items.map((item: any, n: number) => {
                const config = ingredients.find(
                  (i) => i.id === item.ingredient_id,
                );
                return (
                  // biome-ignore lint/suspicious/noArrayIndexKey: Saved purchase lines keep their original positions.
                  <li key={n}>
                    {config?.name || "Ingredient"}:{" "}
                    {item.quantity / (config?.scale || 1)} {config?.unit} ·{" "}
                    {ugx(item.cost)}
                  </li>
                );
              })}
            </ul>
          )}
          {e.payload.notes && <p>{e.payload.notes}</p>}
          <small>{e.server_seq ? "Backed up" : "Waiting for backup"}</small>
        </article>
      ))}
      {!filtered.length && !filteredRejected.length && (
        <p>No matching records.</p>
      )}
      {filtered.length + filteredRejected.length > limit && (
        <button
          type="button"
          className="secondary"
          onClick={() => setLimit(limit + 30)}
        >
          Show more records
        </button>
      )}
    </>
  );
}

function Account({
  authenticated,
  onReady,
  onError,
  hasIdentity,
}: {
  authenticated: boolean;
  onReady: () => Promise<void>;
  onError: (e: string) => void;
  hasIdentity: boolean;
}) {
  const [mode, setMode] = useState("signin"),
    [busy, setBusy] = useState(false),
    [info, setInfo] = useState("");
  async function continueWithGoogle() {
    if (!supabase || busy) return;
    setBusy(true);
    setInfo("");
    onError("");
    try {
      const { error } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: {
          redirectTo: new URL(googleCallbackPath, window.location.origin).href,
          queryParams: { prompt: "select_account" },
        },
      });
      if (error) throw error;
    } catch (err) {
      setBusy(false);
      onError(errorText(err));
    }
  }
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    onError("");
    if (!supabase) {
      onError(
        "Add Supabase settings using .env.example and the deployment guide.",
      );
      return;
    }
    const f = new FormData(e.currentTarget);
    setBusy(true);
    try {
      if (authenticated && mode !== "join") {
        await rpc("create_bakery", {
          bakery_name: f.get("bakery"),
          person_name: f.get("name"),
        });
        await onReady();
      } else if (mode === "join") {
        await rpc("accept_invitation", {
          invite_token: f.get("token"),
          person_name: f.get("name"),
        });
        await onReady();
      } else if (mode === "signup") {
        const { data, error } = await supabase.auth.signUp({
          email: String(f.get("email")),
          password: String(f.get("password")),
        });
        if (error) throw error;
        if (!data.session) {
          setInfo("Check your email to confirm your account, then sign in.");
          setMode("signin");
        }
      } else {
        const { error } = await supabase.auth.signInWithPassword({
          email: String(f.get("email")),
          password: String(f.get("password")),
        });
        if (error) throw error;
      }
    } catch (err) {
      onError(errorText(err));
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <h1>
        {authenticated
          ? "Your bakery"
          : mode === "signup"
            ? "Create an account"
            : "Sign in"}
      </h1>
      {!supabase && (
        <p className="warning">
          Setup needed: configure the two public Supabase environment variables.
          See docs/deployment.md.
        </p>
      )}
      {info && <p role="status">{info}</p>}
      {hasIdentity && !authenticated && (
        <p>
          Your phone records remain available offline. Sign in with the same
          account to back them up.
        </p>
      )}
      {!authenticated && (
        <div className="account-provider">
          <button
            type="button"
            disabled={!supabase || busy}
            onClick={() => void continueWithGoogle()}
          >
            Continue with Google
          </button>
          <p className="account-divider">
            <span>Or use email</span>
          </p>
        </div>
      )}
      <form onSubmit={submit}>
        {!authenticated ? (
          <>
            <label>
              Email
              <input name="email" type="email" autoComplete="email" required />
            </label>
            <label>
              Password
              <input
                name="password"
                type="password"
                autoComplete={
                  mode === "signup" ? "new-password" : "current-password"
                }
                minLength={8}
                required
              />
            </label>
            <button type="submit" disabled={busy}>
              {busy
                ? "Please wait…"
                : mode === "signup"
                  ? "Create account"
                  : "Sign in"}
            </button>
            <button
              type="button"
              className="secondary"
              onClick={() => setMode(mode === "signup" ? "signin" : "signup")}
            >
              {mode === "signup"
                ? "I already have an account"
                : "Create an account"}
            </button>
          </>
        ) : (
          <>
            {!hasIdentity && (
              <>
                <p>
                  Create your bakery once, or use the invitation from its owner.
                </p>
                <label>
                  Your name
                  <input name="name" required maxLength={120} />
                </label>
                <label>
                  Setup
                  <select
                    value={mode === "join" ? "join" : "create"}
                    onChange={(e) => setMode(e.target.value)}
                  >
                    <option value="create">Create a bakery</option>
                    <option value="join">Join with invitation</option>
                  </select>
                </label>
                {mode === "join" ? (
                  <label>
                    Invitation code
                    <input name="token" required />
                  </label>
                ) : (
                  <label>
                    Bakery name
                    <input name="bakery" required maxLength={120} />
                  </label>
                )}
                <button type="submit" disabled={busy}>
                  {busy
                    ? "Please wait…"
                    : mode === "join"
                      ? "Join bakery"
                      : "Create bakery"}
                </button>
              </>
            )}
            <button
              type="button"
              className="secondary"
              onClick={async () => {
                const result = await supabase?.auth.signOut({ scope: "local" });
                if (result?.error) {
                  onError(errorText(result.error));
                  return;
                }
                await db.meta.delete("identity");
                location.assign("/");
              }}
            >
              Sign out on this phone
            </button>
            <p>
              Signing out keeps unsent records on this phone. Export them before
              sharing or clearing the phone.
            </p>
          </>
        )}
      </form>
    </>
  );
}
function RecordForm({
  type,
  records,
  ingredients,
  locations,
  identity,
  save,
  guided = false,
}: {
  type: EventType;
  records: BusinessEvent[];
  ingredients: Ingredient[];
  locations: Location[];
  identity: Identity;
  save: (t: EventType, p: unknown, e: string) => Promise<void>;
  guided?: boolean;
}) {
  const heading = React.useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (guided) heading.current?.focus();
  }, [guided]);
  const [busy, setBusy] = useState(false),
    [lines, setLines] = useState(1),
    [unitPrice, setUnitPrice] = useState<number | string>(
      () =>
        [...records]
          .reverse()
          .find(
            (e) => e.event_type === "sale" && e.user_id === identity.user_id,
          )?.payload.unit_price ?? "",
    ),
    [quantity, setQuantity] = useState(0),
    [manualAmount, setManualAmount] = useState(""),
    [paidInFull, setPaidInFull] = useState(false),
    [paymentMethod, setPaymentMethod] = useState("cash"),
    [paymentSaleId, setPaymentSaleId] = useState("");
  const saleTotal = quantity * Number(unitPrice);
  const validFullAmount =
    Number.isInteger(saleTotal) && saleTotal > 0 && saleTotal <= 1000000000;
  const amountReceived =
    paymentMethod === "credit"
      ? "0"
      : paidInFull
        ? validFullAmount
          ? String(saleTotal)
          : ""
        : manualAmount;
  const saleBalance = Math.max(0, saleTotal - Number(amountReceived));
  const [formError, setFormError] = useState("");
  const reversed = useMemo(
    () =>
      new Set(
        records
          .filter((event) => event.event_type === "reversal")
          .map((event) => event.payload.event_id),
      ),
    [records],
  );
  const transfers = useMemo(() => {
    if (type !== "receipt") return [];
    const receipts = new Set(
      records
        .filter((event) => event.event_type === "receipt")
        .map((event) => event.payload.transfer_id),
    );
    return records.filter(
      (event) =>
        (identity.role === "seller"
          ? event.event_type === "transfer" && event.payload.destination === identity.location_id
          : event.event_type === "return") &&
        !reversed.has(event.event_id) &&
        event.location_id !== identity.location_id &&
        !receipts.has(event.entity_id),
    );
  }, [type, records, reversed, identity.location_id, identity.role]);
  const outstandingSales = useMemo(
    () =>
      type === "payment"
        ? Object.entries(report(records).sales).filter(
            ([, sale]) => sale.paid < sale.total,
          )
        : [],
    [type, records],
  );
  const paymentSale = outstandingSales.find(
    ([id]) => id === paymentSaleId,
  )?.[1];
  const paymentBalance = paymentSale ? paymentSale.total - paymentSale.paid : 0;
  const number = (
    name: string,
    label: string,
    min = 0,
    extra: Record<string, any> = {},
  ) => (
    <label>
      {label}
      <input
        name={name}
        type="number"
        inputMode="numeric"
        min={min}
        max={1000000000}
        step="1"
        required
        {...extra}
      />
    </label>
  );
  const ingredient = (name = "ingredient_id", required = true) => (
    <label>
      Ingredient
      <select name={name} required={required}>
        <option value="">Choose an ingredient</option>
        {ingredients.map((i) => (
          <option key={i.id} value={i.id}>
            {i.name} ({i.unit})
          </option>
        ))}
      </select>
    </label>
  );
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    const f = new FormData(e.currentTarget);
    if (
      type === "reversal" &&
      !window.confirm(
        "Reverse this record? The original will stay in the audit history.",
      )
    )
      return;
    setBusy(true);
    setFormError("");
    try {
      if (type === "sale" && paidInFull && !validFullAmount)
        throw new Error("Enter a valid sale total to use full payment.");
      const p: Record<string, any> = {};
      for (const [k, v] of f.entries()) p[k] = v;
      for (const k of ["quantity", "unit_price", "amount_received", "amount"])
        if (k in p) p[k] = Number(p[k]);
      const measured = (field: string, ingredientId: string) => {
        const config = ingredients.find((i) => i.id === ingredientId);
        if (!config) throw new Error("Choose an ingredient first.");
        return parseQuantity(String(f.get(field)), config.scale);
      };
      if (type === "purchase")
        p.items = Array.from({ length: lines }, (_, n) => {
          const ingredient_id = String(f.get("ingredient_" + n));
          return {
            ingredient_id,
            quantity: measured("quantity_" + n, ingredient_id),
            cost: Number(f.get("cost_" + n)),
          };
        });
      if (["ingredient_count", "ingredient_adjustment"].includes(type))
        p.quantity = measured("quantity", String(f.get("ingredient_id")));
      const date = String(f.get("effective"));
      delete p.effective;
      await save(type, p, new Date(date + ":00+03:00").toISOString());
    } catch (err) {
      setFormError(errorText(err));
    } finally {
      setBusy(false);
    }
  }
  const needsDefaultPrice =
    type === "sale" &&
    !records.some(
      (event) =>
        event.event_type === "sale" && event.user_id === identity.user_id,
    );
  useEffect(() => {
    if (!needsDefaultPrice) return;
    void db.get<number>("price:" + identity.bakery_id).then((price) => {
      if (typeof price === "number")
        setUnitPrice((current) => (current === "" ? price : current));
    });
  }, [identity.bakery_id, needsDefaultPrice]);
  const localDate = new Date(Date.now() + 3 * 3600000)
    .toISOString()
    .slice(0, 16);
  return (
    <>
      <Link className="back" to="/home">
        <Icon name="back" /> Back to{" "}
        {identity.role === "seller" ? "register" : "overview"}
      </Link>
      <h1 ref={heading} tabIndex={-1}>
        {type === "receipt" && identity.role !== "seller"
          ? "Confirm Returned Bread"
          : titles[type]}
      </h1>
      {type === "receipt" && identity.role !== "seller" ? (
        <aside className="stage-instructions">
          <strong>How to fill this in</strong>
          <p>
            Choose the seller’s return and enter how many loaves you counted at
            the bakery.
          </p>
        </aside>
      ) : (
        <StageInstructions stage={type} />
      )}
      {type === "purchase" && !ingredients.length && (
        <p className="hint">
          {identity.role === "owner" ? (
            <Link to="/admin?guided=1#add-ingredient">
              Add an ingredient before recording a purchase
            </Link>
          ) : (
            "Ask the owner to add ingredients, then tap Sync now to load them on this phone."
          )}
        </p>
      )}
      {type === "transfer" &&
        !locations.some((item) => item.kind === "seller") && (
          <p className="hint">
            A seller must join the bakery before you can hand over bread. Ask
            the owner to invite them, then sync to load their location.
          </p>
        )}
      {formError && (
        <p className="error" role="alert">
          {formError}
        </p>
      )}
      <form className="transaction-form" onSubmit={submit}>
        {[
          "transfer",
          "return",
          "bread_count",
          "damage",
          "bread_adjustment",
          "receipt",
        ].includes(type) &&
          number(
            "quantity",
            type === "receipt"
              ? "Loaves actually received"
              : type === "bread_adjustment"
                ? "Change in loaves (use − for removal)"
                : "Number of loaves",
            type === "bread_adjustment"
              ? -1000000
              : ["bread_count", "receipt"].includes(type)
                ? 0
                : 1,
          )}
        {type === "bread_adjustment" && (
          <label>
            Stock location
            <select
              name="location_id"
              defaultValue={identity.location_id}
              required
            >
              {locations.map((l) => (
                <option value={l.id} key={l.id}>
                  {l.name}
                </option>
              ))}
            </select>
          </label>
        )}
        {type === "transfer" && (
          <label>
            Seller
            <select name="destination" required>
              <option value="">Choose a seller</option>
              {locations
                .filter((l) => l.kind === "seller")
                .map((l) => (
                  <option value={l.id} key={l.id}>
                    {l.name}
                  </option>
                ))}
            </select>
          </label>
        )}
        {type === "receipt" && (
          <>
            <label>
              Handover
              <select name="transfer_id" required>
                <option value="">Choose a handover</option>
                {transfers.map((t) => (
                  <option key={t.entity_id} value={t.entity_id}>
                    {t.entity_id.slice(0, 8)} · {t.payload.quantity} loaves ·{" "}
                    {displayTime(t.effective_at)}
                  </option>
                ))}
              </select>
            </label>
            <p>
              Enter what you counted. A difference is kept for the owner to
              review.
            </p>
          </>
        )}
        {type === "sale" && (
          <>
            {number("quantity", "Loaves sold", 1, {
              onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
                setQuantity(Number(e.target.value)),
            })}
            {number("unit_price", "Price of one loaf (UGX)", 0, {
              value: unitPrice,
              onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
                setUnitPrice(Number(e.target.value)),
            })}
            <div className="checkout-summary">
              <div>
                <span>Sale total</span>
                <strong>{ugx(saleTotal)}</strong>
              </div>
              <div>
                <span>Balance due</span>
                <strong>{ugx(saleBalance)}</strong>
              </div>
            </div>
            <label>
              Payment method
              <select
                name="method"
                value={paymentMethod}
                onChange={(event) => {
                  setPaymentMethod(event.target.value);
                  if (event.target.value === "credit") {
                    setPaidInFull(false);
                    setManualAmount("0");
                  }
                }}
              >
                <option value="cash">Cash</option>
                <option value="mobile_money">Mobile money</option>
                <option value="credit">Credit — no payment yet</option>
              </select>
            </label>
            <label className="check-option">
              <input
                type="checkbox"
                checked={paidInFull}
                disabled={
                  paymentMethod === "credit" ||
                  (!validFullAmount && !paidInFull)
                }
                onChange={(event) => setPaidInFull(event.target.checked)}
              />
              Use full sale total
            </label>
            {number("amount_received", "Money received now (UGX)", 0, {
              value: amountReceived,
              readOnly: paymentMethod === "credit" || paidInFull,
              max: Math.min(saleTotal, 1000000000),
              onChange: (event: React.ChangeEvent<HTMLInputElement>) =>
                setManualAmount(event.target.value),
            })}
            <label>
              Sale type
              <select name="kind">
                <option value="retail">Retail</option>
                <option value="wholesale">Wholesale</option>
              </select>
            </label>
            <label>
              Customer (required for unpaid bread)
              <input
                name="customer"
                maxLength={120}
                required={saleBalance > 0}
              />
            </label>
          </>
        )}
        {type === "payment" && (
          <>
            <label>
              Sale
              <select
                name="sale_id"
                required
                value={paymentSaleId}
                onChange={(event) => setPaymentSaleId(event.target.value)}
              >
                <option value="">Choose an unpaid sale</option>
                {outstandingSales.map(([id, sale]) => (
                  <option key={id} value={id}>
                    {sale.customer || "Customer"} · {id.slice(0, 8)} ·{" "}
                    {ugx(sale.total - sale.paid)} due
                  </option>
                ))}
              </select>
            </label>
            {paymentSale && (
              <p>Balance due on this phone: {ugx(paymentBalance)}</p>
            )}
            {!outstandingSales.length && <p>No unpaid sales on this phone.</p>}
            {number("amount", "Money received (UGX)", 1, {
              key: paymentSaleId,
              disabled: !paymentSale,
              max: paymentBalance,
            })}
            <label>
              Payment method
              <select name="method">
                <option value="cash">Cash</option>
                <option value="mobile_money">Mobile money</option>
              </select>
            </label>
          </>
        )}
        {type === "purchase" && (
          <>
            <p>
              Enter quantities in the unit shown next to the ingredient, such as
              1.5 kg or 2 litres.
            </p>
            {Array.from({ length: lines }, (_, n) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: New purchase lines are appended in order.
              <fieldset key={n}>
                <legend>Item {n + 1}</legend>
                {ingredient("ingredient_" + n)}
                {number(
                  "quantity_" + n,
                  "Quantity in the ingredient’s unit",
                  0,
                  { step: "any", inputMode: "decimal" },
                )}
                {number("cost_" + n, "Total paid for this item (UGX)")}
              </fieldset>
            ))}
            {lines < 30 && (
              <button
                type="button"
                className="secondary"
                onClick={() => setLines(lines + 1)}
              >
                Add another item
              </button>
            )}
            <label>
              Supplier (optional)
              <input name="supplier" maxLength={120} />
            </label>
          </>
        )}
        {["ingredient_count", "ingredient_adjustment"].includes(type) && (
          <>
            {ingredient()}
            {number(
              "quantity",
              type === "ingredient_count"
                ? "Quantity counted in the ingredient’s unit"
                : "Change in ingredient quantity (− for use or loss)",
              type === "ingredient_count" ? 0 : -1000000000,
              { step: "any", inputMode: "decimal" },
            )}
            {type === "ingredient_adjustment" && (
              <label>
                Reason
                <select name="classification">
                  <option value="estimated_production_use">
                    Estimated production use
                  </option>
                  <option value="wastage">Wastage</option>
                  <option value="spoilage">Spoilage</option>
                  <option value="measurement_discrepancy">
                    Measurement discrepancy
                  </option>
                  <option value="other">Other adjustment</option>
                </select>
              </label>
            )}
            <p>
              Counts do not automatically become production costs. Classify the
              difference separately after review.
            </p>
          </>
        )}
        {type === "expense" && (
          <>
            <label>
              Category
              <select name="category">
                {[
                  "Transport",
                  "Electricity",
                  "Water",
                  "Fuel",
                  "Wages",
                  "Repairs",
                  "Packaging",
                  "Other",
                ].map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </label>
            {number("amount", "Amount paid (UGX)", 1)}
            <p>
              Record ingredients under Bought Ingredients, so costs are counted
              once.
            </p>
          </>
        )}
        {type === "resolution" && (
          <>
            <label>
              Observation to resolve
              <select name="event_id" required>
                <option value="">Choose a count or handover</option>
                {records
                  .filter((r) =>
                    ["bread_count", "ingredient_count", "receipt"].includes(
                      r.event_type,
                    ),
                  )
                  .map((r) => (
                    <option key={r.event_id} value={r.event_id}>
                      {titles[r.event_type]} · {r.entity_id.slice(0, 8)} ·{" "}
                      {displayTime(r.effective_at)}
                    </option>
                  ))}
              </select>
            </label>
            <p>
              Review the count, record any necessary stock adjustments, and
              explain the decision. Both original observations stay in the audit
              trail.
            </p>
          </>
        )}
        {type === "reversal" && (
          <>
            <label>
              Record to reverse
              <select name="event_id" required>
                <option value="">Choose a record</option>
                {records
                  .filter(
                    (r) =>
                      !["reversal", "receipt", "resolution"].includes(
                        r.event_type,
                      ) && !reversed.has(r.event_id),
                  )
                  .map((r) => (
                    <option key={r.event_id} value={r.event_id}>
                      {titles[r.event_type]} · {r.entity_id.slice(0, 8)} ·{" "}
                      {displayTime(r.effective_at)}
                    </option>
                  ))}
              </select>
            </label>
            <p>
              The original stays in the audit trail. The server may require
              linked payments to be reversed first.
            </p>
          </>
        )}
        <label>
          {["reversal", "bread_adjustment", "resolution"].includes(type)
            ? "Reason for correction"
            : "Notes (optional)"}
          <textarea
            name="notes"
            maxLength={500}
            minLength={
              ["reversal", "bread_adjustment", "resolution"].includes(type)
                ? 3
                : undefined
            }
            required={["reversal", "bread_adjustment", "resolution"].includes(
              type,
            )}
          />
        </label>
        <label>
          When did this happen? (Kampala)
          <input
            name="effective"
            type="datetime-local"
            defaultValue={localDate}
            required
          />
        </label>
        <button type="submit" disabled={busy}>
          {busy ? "Saving on this phone…" : "Save record"}
        </button>
        <p className="hint">
          Saved means stored on this phone. Backup is confirmed separately.
        </p>
      </form>
    </>
  );
}
function Reports({
  records,
  locations,
  ingredients,
  pending,
}: {
  records: BusinessEvent[];
  locations: Location[];
  ingredients: Ingredient[];
  pending: number;
}) {
  const facts = activeFacts(records),
    t = report(records),
    today = report(
      facts.filter(
        (e) =>
          businessDate(e.effective_at) ===
          businessDate(new Date().toISOString()),
      ),
    );
  const items = [
    ["Today’s sales", ugx(today.revenue)],
    ["Revenue, all records", ugx(t.revenue)],
    ["Money collected", ugx(t.cash)],
    ["Customer credit outstanding", ugx(t.debt)],
    ["Bread produced", t.produced + " loaves"],
    ["Bread allocated", t.allocated + " loaves"],
    ["Bread in transit", t.inTransit + " loaves"],
    ["Bread wasted", t.wasted + " loaves"],
    ["Ingredient purchases", ugx(t.purchases)],
    ["Estimated ingredient production use", ugx(t.estimatedUse)],
    ["Operating expenses", ugx(t.expenses)],
    ["Waiting for backup", String(pending)],
  ];
  return (
    <>
      <h1>Reports</h1>
      <p>
        Includes local records waiting for backup. Ingredient costs use recorded
        bake inputs and classified stock differences.
      </p>
      <dl>
        {items.map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
      <h2>Bread by location</h2>
      <dl>
        {locations.map((l) => (
          <div key={l.id}>
            <dt>{l.name}</dt>
            <dd>{t.stock[l.id] || 0} loaves</dd>
          </div>
        ))}
      </dl>
      <h2>Ingredient balances</h2>
      <dl>
        {ingredients.map((i) => (
          <div key={i.id}>
            <dt>{i.name}</dt>
            <dd>
              {(t.ingredients[i.id]?.quantity || 0) / i.scale} {i.unit}
            </dd>
          </div>
        ))}
      </dl>
      <p>
        Balances use purchases and classified adjustments. Physical counts
        remain separate observations.
      </p>
      <h2>Sales by seller</h2>
      {Array.from(
        new Set(
          records.filter((e) => e.event_type === "sale").map((e) => e.user_id),
        ),
      ).map((id) => (
        <p key={id}>
          {locations.find(
            (l) => l.id === records.find((e) => e.user_id === id)?.location_id,
          )?.name || id.slice(0, 8)}
          : {ugx(report(facts.filter((e) => e.user_id === id)).revenue)}
        </p>
      ))}
      <h2>Profit estimates</h2>
      <p>
        Revenue less estimated ingredient use and expenses:{" "}
        <strong>{ugx(t.estimatedProductionMargin)}</strong>.
      </p>
      <p>
        This is a production-period margin. Purchases are not subtracted again.
      </p>
      {t.canEstimate ? (
        <dl>
          {[
            ["Estimated production ingredient cost", t.estimatedUse],
            ["Estimated cost of bread sold", t.estimatedCostSold],
            ["Estimated gross profit", t.estimatedGross],
            ["Estimated net profit", t.estimatedNet],
          ].map(([k, v]) => (
            <div key={String(k)}>
              <dt>{k}</dt>
              <dd>{ugx(Number(v))}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <p>
          Cost of bread sold and profit estimates need costed ingredient use and
          enough recorded production first.
        </p>
      )}
      <p>
        Estimates spread all classified ingredient production costs equally
        across all recorded production. Net profit also subtracts operating
        expenses and the estimated ingredient cost of damaged bread. These are
        cumulative estimates. Open Records to view individual bake costs.
      </p>
      <h2 id="differences">Review differences</h2>
      {t.discrepancies.length ? (
        t.discrepancies.map((s, n) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: The ledger returns display text that can repeat.
          <p className="warning" key={n}>
            {s}
          </p>
        ))
      ) : (
        <p>No differences detected in downloaded records.</p>
      )}
    </>
  );
}
function Admin({
  locations,
  onError,
  onMessage,
  refresh,
  guided,
}: {
  locations: Location[];
  onError: (e: string) => void;
  onMessage: (e: string) => void;
  refresh: () => Promise<unknown>;
  guided: boolean;
}) {
  const [busy, setBusy] = useState(false),
    [token, setToken] = useState(""),
    [audit, setAudit] = useState<OwnerOverviewData>();
  const location = useLocation();
  const ingredientHeading = React.useRef<HTMLHeadingElement>(null);
  const users = audit?.[0].users;
  const phones = audit?.[1].devices.filter((phone) => !phone.revoked);
  const people = new Map(users?.map((user) => [user.user_id, user.name]));
  useEffect(() => {
    if (location.hash === "#add-ingredient") ingredientHeading.current?.focus();
  }, [location.hash]);
  async function submit(e: FormEvent<HTMLFormElement>, action: string) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    if (
      action === "revoke_device" &&
      !window.confirm("Revoke this phone’s access to synchronization?")
    )
      return;
    if (
      action === "role" &&
      !window.confirm("Change this user’s access to bakery records?")
    )
      return;
    setBusy(true);
    try {
      if (action === "invite")
        setToken(
          await rpc<string>("invite_user", {
            invite_email: f.get("email"),
            invite_role: f.get("role"),
          }),
        );
      else {
        const body = Object.fromEntries(f);
        if ("scale" in body) (body as any).scale = Number(body.scale);
        if ("price" in body) (body as any).price = Number(body.price);
        await rpc("owner_config", { action, body });
      }
      await refresh();
      onMessage("Owner settings saved on the server.");
      form.reset();
    } catch (err) {
      onError(errorText(err));
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <h1>Owner administration</h1>
      <p>Internet and a signed-in owner account are required.</p>
      <h2>Invite a user</h2>
      <form onSubmit={(e) => void submit(e, "invite")}>
        <label>
          Email
          <input name="email" type="email" required />
        </label>
        <label>
          Role
          <select name="role">
            <option value="seller">Seller</option>
            <option value="manager">Manager</option>
          </select>
        </label>
        <button type="submit" disabled={busy}>
          Create invitation
        </button>
      </form>
      {token && (
        <div className="notice">
          <p>
            Share this code privately with the invited person. It expires in
            seven days.
          </p>
          <code>{token}</code>
        </div>
      )}
      <h2 id="add-ingredient" tabIndex={-1} ref={ingredientHeading}>
        Add ingredient
      </h2>
      {guided && <StageInstructions stage="ingredients" />}
      <form onSubmit={(e) => void submit(e, "ingredient")}>
        <label>
          Name
          <input name="name" required maxLength={120} />
        </label>
        <label>
          Unit
          <input name="unit" placeholder="kg, litre, piece" required />
        </label>
        <label>
          Quantity precision scale
          <input
            name="scale"
            type="number"
            inputMode="numeric"
            min="1"
            max="1000000"
            step="1"
            defaultValue="1000"
            required
          />
        </label>
        <p className="hint">
          Keep 1000 for amounts such as 1.5 kg. Use 1 for whole pieces only.
        </p>
        <button type="submit" disabled={busy}>
          Add ingredient
        </button>
      </form>
      {guided && (
        <Link className="button secondary" to="/home?guide=purchase">
          Continue to ingredient purchases
        </Link>
      )}
      <h2>Default bread price</h2>
      <form onSubmit={(e) => void submit(e, "price")}>
        <label>
          Price per loaf (UGX)
          <input
            name="price"
            type="number"
            inputMode="numeric"
            min="0"
            max="1000000000"
            step="1"
            required
          />
        </label>
        <button type="submit" disabled={busy}>
          Save default price
        </button>
      </form>
      <h2>Rename a location</h2>
      <form onSubmit={(e) => void submit(e, "location")}>
        <label htmlFor="owner-stock-location">
          Stock location
          {locations.length ? (
            <select id="owner-stock-location" name="location_id" required>
              <option value="">Choose a location</option>
              {locations.map((item) => (
                <option value={item.id} key={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
          ) : (
            <input
              id="owner-stock-location"
              name="location_id"
              required
              placeholder="Location ID"
            />
          )}
        </label>
        <label>
          Name
          <input name="name" required maxLength={120} />
        </label>
        <button type="submit" disabled={busy}>
          Rename location
        </button>
      </form>
      <h2>Users and phones</h2>
      <button
        type="button"
        className="secondary"
        onClick={async () => {
          try {
            setAudit(await rpc<OwnerOverviewData>("owner_overview"));
          } catch (e) {
            onError(errorText(e));
          }
        }}
      >
        Load users, phones and audit trail
      </button>
      <h3>Revoke a phone</h3>
      <form onSubmit={(e) => void submit(e, "revoke_device")}>
        <label htmlFor="owner-phone">
          Phone
          {phones ? (
            <select id="owner-phone" name="device_id" required>
              <option value="">Choose an active phone</option>
              {phones.map((phone) => (
                <option value={phone.id} key={phone.id}>
                  {people.get(phone.user_id) ?? phone.user_id} ·{" "}
                  {phone.id.slice(0, 8)} · {displayTime(phone.last_seen)}
                </option>
              ))}
            </select>
          ) : (
            <input
              id="owner-phone"
              name="device_id"
              required
              placeholder="Phone ID"
            />
          )}
        </label>
        <button type="submit" disabled={busy}>
          Revoke device
        </button>
      </form>
      <h3>Change user role</h3>
      <form onSubmit={(e) => void submit(e, "role")}>
        <label htmlFor="owner-user">
          User
          {users ? (
            <select id="owner-user" name="user_id" required>
              <option value="">Choose a user</option>
              {users
                .filter((user) => user.role !== "owner")
                .map((user) => (
                  <option value={user.user_id} key={user.user_id}>
                    {user.name} · {user.role}
                  </option>
                ))}
            </select>
          ) : (
            <input
              id="owner-user"
              name="user_id"
              required
              placeholder="User ID"
            />
          )}
        </label>
        <label>
          Role
          <select name="role">
            <option value="seller">Seller</option>
            <option value="manager">Manager</option>
          </select>
        </label>
        <button type="submit" disabled={busy}>
          Change role
        </button>
      </form>
      {audit && <h2>Users, phones and audit trail</h2>}
      {audit && <OwnerOverview data={audit} />}
    </>
  );
}
createRoot(document.getElementById("root")!).render(
  <BrowserRouter>
    <App />
  </BrowserRouter>,
);
if ("serviceWorker" in navigator && (import.meta as any).env.PROD)
  window.addEventListener("load", () => {
    void navigator.serviceWorker.register("/sw.js");
  });
