"""In-process dataset store: at most 8 datasets, 60 minute TTL, LRU eviction."""

from __future__ import annotations

import time
import uuid
from collections import OrderedDict
from dataclasses import dataclass, field
from typing import Callable

from .config import STORE_MAX_DATASETS, STORE_TTL_SECONDS
from .csv_parser import ColumnInfo, ParseWarning


@dataclass
class Dataset:
    file_name: str
    size_bytes: int
    encoding: str
    delimiter: str
    columns: list[ColumnInfo]
    rows: list[list[str | None]]
    numeric_columns: list[str]
    datetime_columns: list[str]
    warnings: list[ParseWarning] = field(default_factory=list)
    dataset_id: str = ""
    created_at: float = 0.0

    @property
    def row_count(self) -> int:
        return len(self.rows)

    @property
    def column_count(self) -> int:
        return len(self.columns)

    def column_by_name(self, name: str) -> ColumnInfo | None:
        for column in self.columns:
            if column.name == name:
                return column
        return None


class DatasetStore:
    """A small LRU cache with a time-to-live, held in process memory."""

    def __init__(
        self,
        max_datasets: int = STORE_MAX_DATASETS,
        ttl_seconds: float = STORE_TTL_SECONDS,
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        self._max_datasets = max_datasets
        self._ttl_seconds = ttl_seconds
        self._clock = clock
        self._items: "OrderedDict[str, Dataset]" = OrderedDict()

    def _purge(self) -> None:
        now = self._clock()
        expired = [
            key
            for key, dataset in self._items.items()
            if now - dataset.created_at > self._ttl_seconds
        ]
        for key in expired:
            del self._items[key]

    def put(self, dataset: Dataset) -> str:
        self._purge()
        dataset_id = uuid.uuid4().hex
        dataset.dataset_id = dataset_id
        dataset.created_at = self._clock()
        self._items[dataset_id] = dataset
        while len(self._items) > self._max_datasets:
            self._items.popitem(last=False)
        return dataset_id

    def get(self, dataset_id: str) -> Dataset | None:
        self._purge()
        dataset = self._items.get(dataset_id)
        if dataset is None:
            return None
        self._items.move_to_end(dataset_id)
        return dataset

    def delete(self, dataset_id: str) -> bool:
        self._purge()
        return self._items.pop(dataset_id, None) is not None

    def clear(self) -> None:
        self._items.clear()

    def __len__(self) -> int:
        self._purge()
        return len(self._items)


default_store = DatasetStore()
