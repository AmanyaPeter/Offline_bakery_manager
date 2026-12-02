import {
  createElement,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { Link } from "react-router-dom";
import {
  parseQuantity,
  report,
  ugx,
  validate,
  type BusinessEvent,
  type Identity,
  type Ingredient,
} from "./domain";
import { Icon } from "./material";
import "@material/web/button/filled-button.js";
import { StageInstructions } from "./workflow";

function readBake(form: FormData, ingredients: Ingredient[]) {
  const inputs = form.getAll("ingredient");
  const amounts = form.getAll("ingredientQuantity");
  const primary = inputs.flatMap((id, index) => {
    const amount = String(amounts[index] ?? "").trim();
    if (!id && !amount) return [];
    const ingredient = ingredients.find((item) => item.id === id);
    if (!ingredient || !amount)
      throw new Error(
        "Choose an ingredient and enter its quantity for each line used.",
      );
    const quantity = parseQuantity(amount, ingredient.scale);
    if (quantity < 1 || quantity > 1_000_000)
      throw new Error(`Check the quantity used for ${ingredient.name}.`);
    return [{ ingredient_id: ingredient.id, quantity }];
  });
  if (
    new Set(primary.map((item) => item.ingredient_id)).size !== primary.length
  )
    throw new Error("Enter each ingredient once.");

  const effective = new Date(String(form.get("effective")) + ":00+03:00");
  if (Number.isNaN(effective.getTime()))
    throw new Error("Enter a valid production date and time.");

  const directCost = form.get("bakingCost");
  return {
    effective: effective.toISOString(),
    payload: validate("production", {
      quantity: Number(form.get("quantity")),
      inputs: primary.length ? primary : undefined,
      baking_cost: directCost ? Number(directCost) : undefined,
      notes: String(form.get("notes") ?? ""),
    }),
  };
}

export default function ProductionForm({
  day,
  guided,
  identity,
  ingredients,
  records,
  save,
}: {
  day: string | null;
  guided: boolean;
  identity: Identity;
  ingredients: Ingredient[];
  records: BusinessEvent[];
  save: (payload: unknown, effective: string) => Promise<void>;
}) {
  const [rows, setRows] = useState([0]);
  const nextRow = useRef(1);
  const [selected, setSelected] = useState<Record<number, string>>({});
  const [formData, setFormData] = useState<FormData>();
  const deferredForm = useDeferredValue(formData);
  const [busy, setBusy] = useState(false);
  const saving = useRef(false);
  const [error, setError] = useState("");
  const form = useRef<HTMLFormElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const [previewId] = useState(() => crypto.randomUUID());
  const [localTime] = useState(() =>
    new Date(Date.now() + 3 * 3600000).toISOString().slice(0, 16),
  );
  const effectiveDefault =
    day && /^\d{4}-\d{2}-\d{2}$/.test(day)
      ? day + localTime.slice(10)
      : localTime;

  useEffect(() => {
    if (guided) heading.current?.focus();
  }, [guided]);

  useEffect(() => {
    if (form.current && rows.length) setFormData(new FormData(form.current));
  }, [rows.length]);

  const preview = useMemo(() => {
    if (!deferredForm) return null;
    try {
      const bake = readBake(deferredForm, ingredients);
      const candidate: BusinessEvent = {
        ...identity,
        event_type: "production",
        payload: bake.payload,
        effective_at: bake.effective,
        client_created_at: new Date().toISOString(),
        device_id: previewId,
        entity_id: previewId,
        event_id: previewId,
        schema_version: 1,
      };
      const ledger = report([...records, candidate], previewId);
      return {
        batch: ledger.batchCosts[previewId],
        ingredients: ledger.previewIngredientCosts,
      };
    } catch {
      return null;
    }
  }, [deferredForm, ingredients, identity, previewId, records]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving.current) return;
    saving.current = true;
    setBusy(true);
    setError("");
    try {
      const bake = readBake(new FormData(event.currentTarget), ingredients);
      await save(bake.payload, bake.effective);
    } catch (cause) {
      setError(
        cause instanceof Error && cause.name !== "ZodError"
          ? cause.message
          : "Check the loaf count, ingredient quantities and costs.",
      );
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }

  return (
    <>
      <Link
        className="back"
        to={
          guided
            ? "/home?guide=production"
            : day
              ? `/batches?date=${day}`
              : "/batches"
        }
      >
        <Icon name="back" /> Back to {guided ? "guide" : "production"}
      </Link>
      <h1 ref={heading} tabIndex={-1}>
        Record Production
      </h1>
      {guided && <StageInstructions stage="production" />}
      <form
        ref={form}
        className="transaction-form production-form"
        onChange={(event) => setFormData(new FormData(event.currentTarget))}
        onSubmit={submit}
      >
        <label>
          Production date and time (Kampala)
          <input
            name="effective"
            type="datetime-local"
            defaultValue={effectiveDefault}
            required
          />
        </label>
        <label>
          Number of loaves
          <input
            name="quantity"
            type="number"
            inputMode="numeric"
            min={1}
            max={1_000_000}
            step={1}
            required
          />
        </label>
        <fieldset>
          <legend>Ingredients used</legend>
          <p className="hint">
            Use the quantities you measured. Cost estimates use recorded
            ingredient purchases.
          </p>
          {!ingredients.length && (
            <p className="hint">
              No ingredients are available on this phone. You can still save the
              loaf count.
            </p>
          )}
          {rows.map((row) => {
            const choice = ingredients.find(
              (item) => item.id === selected[row],
            );
            const cost = choice && preview?.ingredients.get(choice.id);
            return (
              <div className="ingredient-line" key={row}>
                <label>
                  Ingredient
                  <select
                    name="ingredient"
                    value={selected[row] ?? ""}
                    onChange={(event) =>
                      setSelected({ ...selected, [row]: event.target.value })
                    }
                  >
                    <option value="">Choose an ingredient</option>
                    {ingredients.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.name} ({item.unit})
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  {choice ? `Quantity used (${choice.unit})` : "Quantity used"}
                  <input
                    name="ingredientQuantity"
                    type="number"
                    inputMode="decimal"
                    min="0"
                    step="any"
                  />
                </label>
                {cost !== undefined && (
                  <p className="hint">
                    {cost === null
                      ? "Ingredient cost unavailable"
                      : `Estimated ingredient cost ${ugx(cost)}`}
                  </p>
                )}
                {rows.length > 1 && (
                  <button
                    className="text"
                    type="button"
                    onClick={() => setRows(rows.filter((item) => item !== row))}
                  >
                    Remove {choice?.name ?? "ingredient line"}
                  </button>
                )}
              </div>
            );
          })}
          {ingredients.length > 0 && rows.length < 30 && (
            <button
              className="secondary"
              type="button"
              onClick={() => setRows([...rows, nextRow.current++])}
            >
              <Icon name="add" /> Add ingredient
            </button>
          )}
        </fieldset>
        <label>
          Other baking costs (UGX, optional)
          <input
            name="bakingCost"
            type="number"
            inputMode="numeric"
            min={0}
            max={1_000_000_000}
            step={1}
            aria-describedby="baking-cost-hint"
          />
        </label>
        <p className="hint" id="baking-cost-hint">
          Include fuel or paid labor for this batch here. Enter each cost once.
        </p>
        <label>
          Notes (optional)
          <textarea name="notes" maxLength={500} />
        </label>
        <dl className="production-summary" aria-live="polite">
          <div>
            <dt>Estimated total cost</dt>
            <dd>{preview?.batch ? ugx(preview.batch.total) : "Unavailable"}</dd>
          </div>
          <div>
            <dt>Estimated cost per loaf</dt>
            <dd>
              {preview?.batch ? ugx(preview.batch.perLoaf) : "Unavailable"}
            </dd>
          </div>
        </dl>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        {createElement(
          "md-filled-button",
          { type: "submit", disabled: busy ? "" : undefined },
          busy ? "Saving on this phone…" : "Save record",
        )}
      </form>
    </>
  );
}
