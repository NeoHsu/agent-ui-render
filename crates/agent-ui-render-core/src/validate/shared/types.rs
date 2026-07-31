use serde_json::Value;

#[derive(Debug, Clone)]
pub(in crate::validate) struct ColumnInfo {
    pub(in crate::validate) key: String,
    pub(in crate::validate) type_code: String,
}

#[derive(Debug, Clone)]
pub(in crate::validate) struct DatasetInfo {
    pub(in crate::validate) columns: Vec<ColumnInfo>,
    pub(in crate::validate) rows: Vec<Vec<Value>>,
    pub(in crate::validate) row_count: usize,
    pub(in crate::validate) cell_count: usize,
    pub(in crate::validate) materialized: bool,
}

#[derive(Debug, Clone, Default)]
pub(in crate::validate) struct ValidatedRows {
    pub(in crate::validate) rows: Vec<Vec<Value>>,
    pub(in crate::validate) row_count: usize,
    pub(in crate::validate) cell_count: usize,
}

#[derive(Debug, Clone, Default)]
pub(in crate::validate) struct ContentTotals {
    pub(in crate::validate) metrics: usize,
    pub(in crate::validate) views: usize,
    pub(in crate::validate) alerts: usize,
    pub(in crate::validate) markdown_sections: usize,
    pub(in crate::validate) markdown_chars: usize,
}
