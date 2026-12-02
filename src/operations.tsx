import { useMemo } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  activeFacts,
  businessDate,
  displayTime,
  ugx,
  type BusinessEvent,
  type Ingredient,
  type Role,
  type report,
} from "./domain";
import { Icon, type IconName } from "./material";
import { canAccessPage } from "./permissions";

type Totals = ReturnType<typeof report>;

export function OperationsLinks({
  links,
  label,
  role,
}: {
  links: readonly (readonly [string, string, IconName])[];
  label: string;
  role: Role;
}) {
  const availableLinks = links.filter(([to]) => canAccessPage(role, to));
  if (!availableLinks.length) return null;
  return (
    <nav className="record-links" aria-label={label}>
      {availableLinks.map(([to, text, icon]) => (
        <Link key={to} to={to}>
          <Icon name={icon} />
          <span>{text}</span>
          <Icon name="chevron" />
        </Link>
      ))}
    </nav>
  );
}

export function ProductionOverview({
  records,
  totals,
  history = false,
}: {
  records: BusinessEvent[];
  totals: Totals;
  history?: boolean;
}) {
  const [params, setParams] = useSearchParams();
  const today = businessDate(new Date().toISOString());
  const requestedDay = params.get("date") ?? "";
  const selectedDay = /^\d{4}-\d{2}-\d{2}$/.test(requestedDay)
    ? requestedDay
    : today;
  const batches = useMemo(
    () =>
      activeFacts(records)
        .filter((event) => event.event_type === "production")
        .reverse(),
    [records],
  );
  const daily = batches.filter(
    (batch) => businessDate(batch.effective_at) === selectedDay,
  );
  const loaves = daily.reduce(
    (sum, batch) => sum + Number(batch.payload.quantity),
    0,
  );
  const costed = daily.filter((batch) => totals.batchCosts[batch.event_id]);
  const cost = costed.reduce(
    (sum, batch) => sum + totals.batchCosts[batch.event_id]!.total,
    0,
  );
  const missing = daily.length - costed.length;
  const visible = daily.slice(0, history ? 30 : 5);

  return (
    <>
      {history && <h1>Production</h1>}
      <section aria-label="Daily production">
        <label className="date-filter">
          Reporting date
          <input
            type="date"
            value={selectedDay}
            onChange={(event) => {
              const next = new URLSearchParams(params);
              if (event.target.value) next.set("date", event.target.value);
              else next.delete("date");
              setParams(next, { replace: true });
            }}
          />
        </label>
        <dl className="production-summary">
          <div>
            <dt>Loaves produced</dt>
            <dd>{loaves.toLocaleString("en-UG")}</dd>
          </div>
          <div>
            <dt>Estimated production cost</dt>
            <dd>{daily.length && !missing ? ugx(cost) : "Unavailable"}</dd>
          </div>
          <div>
            <dt>Estimated cost per loaf</dt>
            <dd>{loaves && !missing ? ugx(cost / loaves) : "Unavailable"}</dd>
          </div>
        </dl>
        {missing > 0 && (
          <p className="hint">
            {missing} {missing === 1 ? "batch needs" : "batches need"}{" "}
            ingredient quantities or priced stock for a complete estimate.
          </p>
        )}
        <Link
          className="button primary-action"
          to={`/production?date=${selectedDay}`}
        >
          <Icon name="add" /> Record Production
        </Link>
      </section>
      <section aria-label="Production batches">
        <h2>{history ? "Batches" : "Recent batches for this date"}</h2>
        {visible.length ? (
          <ul className="batch-list">
            {visible.map((batch) => {
              const estimate = totals.batchCosts[batch.event_id];
              return (
                <li key={batch.event_id}>
                  <strong>{batch.payload.quantity} loaves</strong>
                  <span>{displayTime(batch.effective_at)}</span>
                  <span>
                    {estimate
                      ? `${ugx(estimate.total)} · ${ugx(estimate.perLoaf)} per loaf`
                      : "Cost unavailable"}
                  </span>
                </li>
              );
            })}
          </ul>
        ) : (
          <p>No production recorded for this date.</p>
        )}
        <Link
          className="block"
          to={
            history
              ? "/records?type=production"
              : `/batches?date=${selectedDay}`
          }
        >
          {history ? "View all production records" : "Production history"}
        </Link>
      </section>
    </>
  );
}

export function Inventory({
  ingredients,
  totals,
  role,
}: {
  ingredients: Ingredient[];
  totals: Totals;
  role: Role;
}) {
  return (
    <>
      <h1>Inventory</h1>
      <OperationsLinks
        label="Inventory actions"
        role={role}
        links={[
          ["/purchase", "Record Ingredient Purchase", "purchase"],
          ["/ingredient_count", "Count Ingredients", "ingredient_count"],
          [
            "/ingredient_adjustment",
            "Classify Ingredient Difference",
            "warning",
          ],
          ["/balance", "Bread Stock", "balance"],
          ["/admin#add-ingredient", "Add Ingredient", "add"],
        ]}
      />
      <h2>Ingredient balances</h2>
      {ingredients.length ? (
        <dl>
          {ingredients.map((ingredient) => (
            <div key={ingredient.id}>
              <dt>{ingredient.name}</dt>
              <dd>
                {(totals.ingredients[ingredient.id]?.quantity ?? 0) /
                  ingredient.scale}{" "}
                {ingredient.unit}
              </dd>
            </div>
          ))}
        </dl>
      ) : (
        <p>No ingredients have been added.</p>
      )}
    </>
  );
}
