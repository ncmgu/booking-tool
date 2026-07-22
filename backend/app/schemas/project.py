from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field


class ProjectCreate(BaseModel):
    display_name: str = Field(min_length=1, max_length=300)


class ProjectRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    account_code: str
    customer_name: str
    display_name: str
    is_archived: bool
    created_at: datetime
    last_used_at: datetime
