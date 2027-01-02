"""Real session records for authenticated fixtures without a login round trip."""

from datetime import timedelta
from uuid import uuid4

from app.core.db import utcnow
from app.core.security import generate_refresh_token, hash_refresh_token, issue_token
from app.modules.identity.models import RefreshSession


def session_headers(db, user):
    session = RefreshSession(
        user_id=user.id,
        family_id=uuid4(),
        token_hash=hash_refresh_token(generate_refresh_token()),
        expires_at=utcnow() + timedelta(hours=1),
    )
    db.add(session)
    db.flush()
    return {"Authorization": f"Bearer {issue_token(user, session.family_id)}"}
