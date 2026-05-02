from typing import Any, TypeVar

from sqlalchemy import Select, select
from sqlalchemy.orm import Session

T = TypeVar("T")


def paginate(query: Select[Any], page: int, page_size: int):
    return query.offset((page - 1) * page_size).limit(page_size)


def list_entities(db: Session, model: type[T], page: int, page_size: int) -> tuple[list[T], int]:
    total = db.query(model).count()
    items = db.execute(paginate(select(model), page, page_size)).scalars().all()
    return items, total


def get_entity(db: Session, model: type[T], entity_id: int) -> T | None:
    return db.get(model, entity_id)


def create_entity(db: Session, model: type[T], payload: dict) -> T:
    entity = model(**payload)
    db.add(entity)
    db.commit()
    db.refresh(entity)
    return entity


def update_entity(db: Session, entity: Any, payload: dict):
    for key, value in payload.items():
        setattr(entity, key, value)
    db.commit()
    db.refresh(entity)
    return entity


def delete_entity(db: Session, entity: Any):
    db.delete(entity)
    db.commit()
