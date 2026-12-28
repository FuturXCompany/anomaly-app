"""Every limit, default and constant of the service, in one place."""

APP_NAME = "anomaly-app"
APP_VERSION = "0.1.0"

# --- Upload limits ---------------------------------------------------------
MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024  # 10 MiB = 10 485 760 bytes
MAX_ROWS = 50_000
MAX_COLUMNS = 200
ACCEPTED_EXTENSIONS = [".csv"]

# --- Detection limits ------------------------------------------------------
MAX_DETECT_CELLS = 1_000_000
MIN_ROWS_FOR_DETECTION = 10
MAX_DEFAULT_SELECTED_COLUMNS = 10

# --- Response shaping ------------------------------------------------------
SAMPLE_ROWS = 5
SAMPLE_VALUES = 3
SCORE_DECIMALS = 4
WARNING_ROW_INDEX_CAP = 50

# --- Sensitivity (contamination) -------------------------------------------
CONTAMINATION_DEFAULT = 0.05
CONTAMINATION_MIN = 0.001
CONTAMINATION_MAX = 0.5
CONTAMINATION_STEP = 0.001

# --- Model -----------------------------------------------------------------
MODEL_NAME = "IsolationForest"
N_ESTIMATORS = 200
RANDOM_STATE = 42
N_JOBS = 1
SCALER_NAME = "StandardScaler"
IMPUTATION = "median"

# --- CSV parsing -----------------------------------------------------------
ENCODINGS = ("utf-8-sig", "utf-8", "cp1252")
DELIMITER_CANDIDATES = (",", ";", "\t", "|")
DELIMITER_SAMPLE_BYTES = 64 * 1024
DELIMITER_CONSISTENCY = 0.9
MAX_BROKEN_LINE_RATIO = 0.10
NUMERIC_COLUMN_THRESHOLD = 0.8
DATETIME_COLUMN_THRESHOLD = 0.8
MISSING_TOKENS = frozenset({"", "na", "n/a", "nan", "null", "none", "-", "?"})

# --- Dataset store ---------------------------------------------------------
STORE_MAX_DATASETS = 8
STORE_TTL_SECONDS = 60 * 60

# --- HTTP ------------------------------------------------------------------
GZIP_MINIMUM_SIZE = 1024
