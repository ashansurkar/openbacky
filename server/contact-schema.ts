export const accountContactSchema=`
CREATE TABLE account_contacts (
 owner TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 recipient TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 created INTEGER NOT NULL,
 last_used INTEGER NOT NULL,
 PRIMARY KEY(owner,recipient),
 CHECK(owner!=recipient)
);
CREATE INDEX account_contacts_recent ON account_contacts(owner,last_used DESC,recipient);
INSERT INTO account_contacts(owner,recipient,created,last_used)
 SELECT owner,recipient,MIN(created),MAX(created) FROM recipient_shares GROUP BY owner,recipient;
CREATE TRIGGER remember_recipient_contact AFTER INSERT ON recipient_shares BEGIN
 INSERT INTO account_contacts(owner,recipient,created,last_used) VALUES(NEW.owner,NEW.recipient,NEW.created,NEW.created)
 ON CONFLICT(owner,recipient) DO UPDATE SET last_used=MAX(account_contacts.last_used,excluded.last_used);
END;
`;
