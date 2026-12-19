import os
import time
import unittest
import uuid
from unittest.mock import patch

import jwt
import verify
from cryptography.hazmat.primitives.asymmetric import ec


@patch.dict(os.environ, SUPABASE_URL="https://fixture.supabase.co")
class Tokens(unittest.TestCase):
    def setUp(self):
        self.key = ec.generate_private_key(ec.SECP256R1())
        self.claims = dict(
            sub=str(uuid.uuid4()),
            session_id=str(uuid.uuid4()),
            email="test@example.org",
            aud="authenticated",
            role="authenticated",
            iat=int(time.time()),
            exp=int(time.time()) + 120,
            iss="https://fixture.supabase.co/auth/v1",
        )

    def run_token(self, claims, key=None):
        token = jwt.encode(
            claims, key or self.key, algorithm="ES256", headers={"kid": "local"}
        )
        with patch("verify.keys") as keys:
            keys.return_value.get_signing_key.return_value = jwt.PyJWK.from_dict(
                jwt.algorithms.ECAlgorithm.to_jwk(self.key.public_key(), as_dict=True)
            )
            return verify.handler(
                {"headers": {"authorization": "Bearer " + token}}, None
            )

    def test_valid(self):
        result = self.run_token(self.claims)
        self.assertTrue(result["isAuthorized"])
        self.assertTrue(result["context"]["uid"].endswith("#" + self.claims["sub"]))

    def test_wrong_signature(self):
        self.assertFalse(
            self.run_token(self.claims, ec.generate_private_key(ec.SECP256R1()))[
                "isAuthorized"
            ]
        )

    def test_rejected_claims(self):
        for bad in [
            dict(iss="other"),
            dict(exp=1),
            dict(aud="anon"),
            dict(role="service_role"),
            dict(is_anonymous=True),
            dict(email=""),
            dict(sub="invalid"),
        ]:
            with self.subTest(bad=bad):
                self.assertFalse(self.run_token({**self.claims, **bad})["isAuthorized"])

    def test_no_token(self):
        self.assertFalse(verify.handler({}, None)["isAuthorized"])


if __name__ == "__main__":
    unittest.main(verbosity=2)
