import { displayTime, type Identity } from "./domain";

type Device = {
  id: string;
  user_id: string;
  revoked: boolean;
  last_seen: string;
};
type AuditEntry = {
  id: string;
  user_id: string;
  action: string;
  created_at: string;
  detail: Record<string, unknown>;
};
export type OwnerOverviewData = [
  { users: Identity[] },
  { devices: Device[] },
  { audit: AuditEntry[] },
];

const actionLabels: Record<string, string> = {
  bakery_created: "Bakery created",
  invitation_created: "Invitation created",
  invitation_accepted: "Invitation accepted",
  ingredient: "Ingredient saved",
  price: "Default price saved",
  location: "Location renamed",
  revoke_device: "Phone revoked",
  role: "User role changed",
};

export function OwnerOverview({ data }: { data: OwnerOverviewData }) {
  const [{ users }, { devices }, { audit }] = data;
  const names = new Map(users.map((user) => [user.user_id, user.name]));
  return (
    <>
      <h3>Users</h3>
      <ul className="batch-list">
        {users.map((user) => (
          <li key={user.user_id}>
            <strong>{user.name}</strong>
            <span>{user.role}</span>
            <span className="identifier">{user.user_id}</span>
          </li>
        ))}
      </ul>
      <h3>Phones</h3>
      {devices.length ? (
        <ul className="batch-list">
          {devices.map((phone) => (
            <li key={phone.id}>
              <strong>{names.get(phone.user_id) ?? phone.user_id}</strong>
              <span>
                {phone.revoked ? "Revoked" : "Active"} · Last seen{" "}
                {displayTime(phone.last_seen)}
              </span>
              <span className="identifier">{phone.id}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p>No phones have synced yet.</p>
      )}
      <h3>Recent owner activity</h3>
      {audit.length ? (
        <ul className="batch-list">
          {audit.map((entry) => (
            <li key={entry.id}>
              <strong>
                {actionLabels[entry.action] ??
                  entry.action.replaceAll("_", " ")}
              </strong>
              <span>
                {names.get(entry.user_id) ?? entry.user_id} ·{" "}
                {displayTime(entry.created_at)}
              </span>
              {Object.keys(entry.detail).length > 0 && (
                <details>
                  <summary>See details</summary>
                  <dl>
                    {Object.entries(entry.detail).map(([key, value]) => (
                      <div key={key}>
                        <dt>{key.replaceAll("_", " ")}</dt>
                        <dd>
                          {typeof value === "string"
                            ? value
                            : JSON.stringify(value)}
                        </dd>
                      </div>
                    ))}
                  </dl>
                </details>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p>No owner activity to show.</p>
      )}
    </>
  );
}
