import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { verifySignedRequest } from "@/lib/meta/signed-request";

const SECRET = "test-app-secret";

function sign(payload: object, secret = SECRET): string {
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const sig = createHmac("sha256", secret).update(body).digest("base64url");
  return `${sig}.${body}`;
}

describe("verifySignedRequest", () => {
  it("returns the user id of a correctly signed request", () => {
    expect(verifySignedRequest(sign({ algorithm: "HMAC-SHA256", user_id: "17841400000000000" }), SECRET)).toEqual({
      userId: "17841400000000000",
    });
  });

  it("tries every secret it is given (the main app's and Instagram's)", () => {
    const signed = sign({ algorithm: "HMAC-SHA256", user_id: "9" }, "instagram-secret");
    expect(verifySignedRequest(signed, [SECRET, "instagram-secret"])).toEqual({ userId: "9" });
    expect(verifySignedRequest(signed, [SECRET, "instagram-secret-2"])).toBeNull();
    expect(verifySignedRequest(sign({ algorithm: "HMAC-SHA256", user_id: "1" }), [SECRET, "instagram-secret"])).toEqual({ userId: "1" });
    expect(verifySignedRequest(signed, [])).toBeNull();
  });

  it("returns null for a wrong secret", () => {
    expect(verifySignedRequest(sign({ algorithm: "HMAC-SHA256", user_id: "1" }, "other"), SECRET)).toBeNull();
  });

  it("returns null when the payload was changed", () => {
    const [sig] = sign({ algorithm: "HMAC-SHA256", user_id: "1" }).split(".");
    const tampered = Buffer.from(JSON.stringify({ algorithm: "HMAC-SHA256", user_id: "2" })).toString("base64url");
    expect(verifySignedRequest(`${sig}.${tampered}`, SECRET)).toBeNull();
  });

  it("returns null for another algorithm, even when correctly signed", () => {
    expect(verifySignedRequest(sign({ algorithm: "HMAC-SHA1", user_id: "1" }), SECRET)).toBeNull();
  });

  it("returns null for malformed input", () => {
    expect(verifySignedRequest("", SECRET)).toBeNull();
    expect(verifySignedRequest("nodot", SECRET)).toBeNull();
    expect(verifySignedRequest("a.b.c", SECRET)).toBeNull();
    expect(verifySignedRequest("short.!!!", SECRET)).toBeNull();
  });

  it("returns null when the user id is missing", () => {
    expect(verifySignedRequest(sign({ algorithm: "HMAC-SHA256" }), SECRET)).toBeNull();
  });

  it("never verifies with an empty or blank secret", () => {
    for (const secret of ["", "   "]) {
      expect(verifySignedRequest(sign({ algorithm: "HMAC-SHA256", user_id: "1" }, secret), secret)).toBeNull();
    }
  });
});
