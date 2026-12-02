import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import type { Role } from "./domain";

const steps = {
  ingredients: {
    title: "Set up ingredients",
    instructions:
      "Add each ingredient you use, such as flour or yeast, and choose the unit you measure it in, such as kg or pieces. You only need to add each ingredient once.",
    action: "Open ingredient setup",
    route: "/admin?guided=1#add-ingredient",
  },
  purchase: {
    title: "Record ingredient purchases",
    instructions:
      "Choose each ingredient you bought. Enter the quantity in its listed unit and the total you paid for that quantity in UGX. The owner can add any missing ingredients in Owner administration.",
    action: "Record a purchase",
    route: "/purchase?guided=1",
  },
  production: {
    title: "Record a bake",
    instructions:
      "Count the loaves you baked and enter the ingredients and quantities you actually used. Add any costs for this batch, such as fuel, under Other costs for this bake.",
    action: "Record a bake",
    route: "/production?guided=1",
  },
  transfer: {
    title: "Give bread to a seller",
    instructions:
      "Choose the seller and enter the number of loaves you hand over. Sync the handover so the seller can sync their phone and confirm what they received. If you sell at the bakery, you can go straight to recording a sale.",
    action: "Record a handover",
    route: "/transfer?guided=1",
  },
  receipt: {
    title: "Confirm bread received",
    instructions:
      "Choose the handover and enter the number of loaves you counted. If the handover is missing, ask the bakery to sync after saving it, then tap Sync now on your phone when online.",
    action: "Confirm a handover",
    route: "/receipt?guided=1",
  },
  sale: {
    title: "Record a bread sale",
    instructions:
      "Enter how many loaves you sold and the price per loaf. Choose a payment method and enter the money received. If the customer paid in full, select Use full sale total. If they still owe money, enter their name.",
    action: "Record a sale",
    route: "/sale?guided=1",
  },
} as const;

type Step = keyof typeof steps;
type GuidePage = Step | "handover" | "done";

const roleSteps: Record<Role, readonly Step[]> = {
  owner: ["ingredients", "purchase", "production", "transfer", "sale"],
  manager: ["purchase", "production", "transfer", "sale"],
  seller: ["receipt", "sale"],
};

export function nextGuidePage(stage: string): GuidePage | undefined {
  switch (stage) {
    case "purchase":
      return "production";
    case "production":
      return "transfer";
    case "transfer":
      return "handover";
    case "receipt":
      return "sale";
    case "sale":
      return "done";
  }
}

export function StageInstructions({ stage }: { stage: string }) {
  if (!Object.hasOwn(steps, stage)) return null;
  return (
    <aside className="stage-instructions">
      <strong>How to fill this in</strong>
      <p>{steps[stage as Step].instructions}</p>
    </aside>
  );
}

export function WorkflowGuide({
  role,
  requestedPage,
  onClose,
}: {
  role: Role;
  requestedPage: string;
  onClose: () => void;
}) {
  const available = roleSteps[role];
  const [page, setPage] = useState<GuidePage>(() =>
    requestedPage === "done" ||
    (requestedPage === "handover" && role !== "seller") ||
    available.includes(requestedPage as Step)
      ? (requestedPage as GuidePage)
      : available[0],
  );
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const current = available.findIndex((step) => step === page);
  const step = current >= 0 ? steps[available[current]] : undefined;

  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  // biome-ignore lint/correctness/useExhaustiveDependencies: Announce each new step when the guide heading changes.
  useEffect(() => {
    heading.current?.focus();
  }, [page]);

  function closeGuide() {
    dialog.current?.close();
    onClose();
  }

  return (
    <dialog
      ref={dialog}
      className="workflow-dialog"
      aria-labelledby="workflow-title"
      onCancel={(event) => {
        event.preventDefault();
        closeGuide();
      }}
    >
      {step && (
        <p className="workflow-position">
          Step {current + 1} of {available.length}
        </p>
      )}
      <h2 ref={heading} tabIndex={-1} id="workflow-title">
        {step?.title ?? (page === "handover" ? "Handover saved" : "Sale saved")}
      </h2>
      <p>
        {step?.instructions ??
          (page === "handover"
            ? "When you’re online, tap Sync now. Ask the seller to sync their phone, open Received Bread, count the loaves, and save the receipt before recording sales at their location."
            : "You can find the sale in Records. If the customer pays the balance later, use Receive Payment in Records.")}
      </p>
      {step && (
        <Link className="button" to={step.route}>
          {step.action}
        </Link>
      )}
      {page === "handover" && (
        <Link className="button" to="/sale?guided=1">
          Record a separate bakery sale
        </Link>
      )}
      {page === "done" && (
        <Link className="button" to="/records">
          View records
        </Link>
      )}
      <div className="workflow-controls">
        {current > 0 && (
          <button
            className="text"
            type="button"
            onClick={() => setPage(available[current - 1])}
          >
            Previous step
          </button>
        )}
        {current >= 0 && current + 1 < available.length && (
          <button
            className="text"
            type="button"
            onClick={() => setPage(available[current + 1])}
          >
            {page === "transfer" ? "Skip to bakery sale" : "Next step"}
          </button>
        )}
        <button className="text" type="button" onClick={closeGuide}>
          Close guide
        </button>
      </div>
    </dialog>
  );
}
