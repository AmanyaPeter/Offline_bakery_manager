const symbols = {
  sale: "point_of_sale",
  production: "bakery_dining",
  transfer: "local_shipping",
  receipt: "download",
  balance: "inventory_2",
  return: "local_shipping",
  records: "history",
  purchase: "category",
  ingredient_count: "inventory_2",
  expense: "receipt_long",
  reports: "assessment",
  home: "home",
  backup: "cloud_done",
  account: "person",
  help: "help",
  chevron: "chevron_right",
  back: "arrow_back",
  sync: "sync",
  offline: "cloud_off",
  warning: "warning",
  add: "add",
  settings: "settings",
  payment: "payments",
} as const;

export type IconName = keyof typeof symbols;

export function Icon({ name }: { name: IconName }) {
  return (
    <span className="material-symbol" aria-hidden="true">
      {symbols[name]}
    </span>
  );
}
