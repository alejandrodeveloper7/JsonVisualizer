import { createContext, useContext } from 'react';

export type Lang = 'es' | 'en';

const es = {
  app_name: 'Json Visualizer',
  open: 'Abrir', save: 'Guardar', save_as: 'Guardar como', undo: 'Deshacer', redo: 'Rehacer',
  format: 'Formatear', minify: 'Minificar', tree: 'Árbol', table: 'Tabla', text: 'Texto', hex: 'Hex',
  search_ph: 'Buscar claves y valores…', keys: 'Claves', values: 'Valores', case: 'Distinguir mayúsculas',
  no_results: 'Sin resultados', results_capped: 'Mostrando los primeros {n}',
  theme_light: 'Modo claro', theme_dark: 'Modo oscuro', language: 'Idioma',
  welcome_title: 'Arrastra aquí un .json o una partida guardada',
  welcome_sub: 'También detecta archivos en Base64, gzip o zlib y los guarda en su formato original.',
  welcome_open: 'Abrir archivo…', recent: 'Recientes', loading: 'Cargando…',
  drop_here: 'Suelta para abrir',
  // status
  nodes: 'nodos', lines: 'líneas', modified: 'Modificado', saved: 'Guardado', parsed_in: 'analizado en {n} ms',
  detected: 'Formato', pipeline_hint: 'Al guardar se vuelven a aplicar estas capas en orden inverso.',
  // layers
  l_bom: 'UTF-8 con BOM', l_utf16le: 'UTF-16 LE', l_utf16be: 'UTF-16 BE', l_gzip: 'gzip', l_zlib: 'zlib', l_base64: 'Base64',
  // kinds
  k_json: 'JSON', k_binaryformatter: '.NET BinaryFormatter', k_bplist: 'plist binario (macOS / iOS)', k_xml: 'XML',
  k_messagepack: 'MessagePack (probable)', k_encrypted: 'Cifrado o comprimido (datos aleatorios)', k_text: 'Texto que no es JSON',
  k_binary: 'Binario desconocido', k_empty: 'Archivo vacío',
  unsupported_title: 'Formato detectado: {k}',
  unsupported_binaryformatter: 'Es un save serializado con BinaryFormatter. La lectura segura de este formato (sin ejecutar nada) llegará en una próxima fase. De momento puedes ver los bytes.',
  unsupported_encrypted: 'Los datos parecen cifrados. La opción de introducir la clave AES llegará en la fase 2. De momento puedes ver los bytes.',
  unsupported_generic: 'Este formato todavía no se puede abrir como árbol. De momento puedes ver los bytes.',
  // issues
  issues: 'Problemas', errors: 'errores', warnings: 'avisos', warning: 'aviso', no_issues: 'JSON válido',
  more_issues: '… y {n} más', line_col: 'línea {l}, col {c}', goto: 'Ir',
  partial_tree: 'El archivo tiene un error en la línea {l}. Se muestra el contenido hasta ese punto. Corrígelo en la pestaña Texto.',
  nonstandard_note: 'JSON no estándar: se puede leer, pero algunos programas lo rechazarán.',
  e_empty: 'El archivo está vacío', e_unexpected_end: 'El archivo termina antes de tiempo (falta cerrar algo)',
  e_unexpected_char: 'Carácter inesperado «{x}»', e_expected_key: 'Se esperaba una clave entre comillas y hay «{x}»',
  e_expected_colon: 'Falta «:» después de la clave (hay «{x}»)', e_expected_comma_obj: 'Falta una coma o «}» (hay «{x}»)',
  e_expected_comma_arr: 'Falta una coma o «]» (hay «{x}»)', e_unterminated_string: 'Texto sin cerrar: falta la comilla final',
  e_newline_in_string: 'Salto de línea dentro de un texto', e_bad_escape: 'Secuencia de escape \\u inválida',
  e_bad_number: 'Número mal escrito', e_trailing: 'Hay contenido después del final del JSON («{x}»)',
  e_unterminated_comment: 'Comentario /* sin cerrar',
  e_missing_comma_eol: 'Falta una coma al final de esta línea',
  w_comment: 'Comentario (no es JSON estándar)', w_trailing_comma: 'Coma sobrante al final',
  w_single_quote: 'Comillas simples', w_unquoted_key: 'Clave sin comillas', w_nan: 'NaN / Infinity (Newtonsoft lo admite)',
  w_plus: 'Número con «+» delante', w_hex: 'Número hexadecimal', w_leading_zero: 'Número con ceros a la izquierda',
  w_number_dot: 'Número con punto al principio o al final', w_bad_escape: 'Escape desconocido en un texto',
  w_line_continuation: 'Texto partido en varias líneas', w_control_char: 'Tabulador o carácter de control dentro de un texto',
  // detail
  details: 'Detalles', path: 'Ruta', copy_path: 'Copiar ruta', copy: 'Copiar', copied: 'Copiado',
  type: 'Tipo', t0: 'null', t1: 'booleano', t2: 'booleano', t3: 'número', t4: 'texto', t5: 'array', t6: 'objeto',
  children_n: '{n} elementos', props_n: '{n} propiedades', size: 'Tamaño', at_line: 'Línea {l}, col {c}',
  key: 'Clave', rename: 'Renombrar', value: 'Valor', apply: 'Aplicar', revert: 'Deshacer cambios',
  delete: 'Eliminar', delete_confirm: '¿Eliminar «{k}»?', add_prop: 'Añadir propiedad', add_item: 'Añadir elemento',
  new_key: 'Nombre de la clave', new_value_json: 'Valor (JSON)', add: 'Añadir',
  edit_json: 'Editar como JSON', view_table: 'Ver como tabla', embedded_json: 'Ver JSON embebido',
  embedded_title: 'JSON guardado dentro de un texto', embedded_invalid: 'El texto no es un JSON válido',
  goto_ref: 'Ir al objeto $id {r}', ref_missing: 'No se encuentra $id {r}', newtonsoft_type: 'Tipo de C# ($type)',
  select_node: 'Selecciona un nodo para ver sus detalles',
  readonly_error: 'Corrige el error de sintaxis para poder editar.',
  big_value: 'Valor demasiado grande para editarlo aquí',
  invalid_number: 'Número no válido', invalid_json: 'JSON no válido: {m} (línea {l}, col {c})',
  err_dup_key: 'Ya existe una propiedad con esa clave', err_invalid_value: 'El valor no es JSON válido',
  err_cannot_edit: 'No se puede editar este nodo',
  root: 'raíz',
  // menu
  m_copy_jsonpath: 'Copiar ruta JSONPath', m_copy_csharp: 'Copiar ruta estilo C#', m_copy_selecttoken: 'Copiar para SelectToken',
  m_copy_value: 'Copiar valor', m_copy_json: 'Copiar JSON formateado', m_expand_all: 'Expandir todo', m_collapse_all: 'Contraer todo',
  m_too_big: 'Demasiado grande para expandirlo todo',
  // table
  table_none: 'Selecciona un array de objetos y pulsa «Ver como tabla».',
  table_rows: '{n} filas', table_col_value: '(valor)', open_in_tree: 'Ver en el árbol',
  // text
  text_apply: 'Aplicar cambios del texto', text_discard: 'Descartar', text_readonly: 'Archivo grande: vista de solo lectura',
  text_modified: 'Has editado el texto', text_invalid: 'El texto tiene errores, pero se puede aplicar igualmente',
  // dialogs
  unsaved_title: 'Cambios sin guardar', unsaved_msg: 'Hay cambios sin guardar en «{n}». ¿Qué quieres hacer?',
  discard: 'Descartar cambios', cancel: 'Cancelar', close: 'Cerrar',
  saved_backup: 'Guardado. Copia del original en {b}', saved_ok: 'Guardado', save_failed: 'No se pudo guardar: {e}',
  open_failed: 'No se pudo abrir: {e}', web_download: 'Descargado como {n}',
  format_comments: 'Formatear quita los comentarios. Puedes deshacerlo con Ctrl+Z.',
  shortcuts: 'Atajos', sc_list: 'Ctrl+O abrir · Ctrl+S guardar · Ctrl+F buscar · F3 siguiente · Ctrl+Z / Ctrl+Y deshacer y rehacer · ←→ plegar y desplegar · F2 renombrar · Supr eliminar',
};

type Dict = typeof es;

const en: Dict = {
  app_name: 'Json Visualizer',
  open: 'Open', save: 'Save', save_as: 'Save as', undo: 'Undo', redo: 'Redo',
  format: 'Format', minify: 'Minify', tree: 'Tree', table: 'Table', text: 'Text', hex: 'Hex',
  search_ph: 'Search keys and values…', keys: 'Keys', values: 'Values', case: 'Match case',
  no_results: 'No results', results_capped: 'Showing the first {n}',
  theme_light: 'Light mode', theme_dark: 'Dark mode', language: 'Language',
  welcome_title: 'Drop a .json or a save file here',
  welcome_sub: 'Base64, gzip and zlib files are detected too, and saved back in their original format.',
  welcome_open: 'Open file…', recent: 'Recent', loading: 'Loading…',
  drop_here: 'Drop to open',
  nodes: 'nodes', lines: 'lines', modified: 'Modified', saved: 'Saved', parsed_in: 'parsed in {n} ms',
  detected: 'Format', pipeline_hint: 'These layers are re-applied in reverse order when saving.',
  l_bom: 'UTF-8 with BOM', l_utf16le: 'UTF-16 LE', l_utf16be: 'UTF-16 BE', l_gzip: 'gzip', l_zlib: 'zlib', l_base64: 'Base64',
  k_json: 'JSON', k_binaryformatter: '.NET BinaryFormatter', k_bplist: 'Binary plist (macOS / iOS)', k_xml: 'XML',
  k_messagepack: 'MessagePack (likely)', k_encrypted: 'Encrypted or compressed (random-looking data)', k_text: 'Text that is not JSON',
  k_binary: 'Unknown binary', k_empty: 'Empty file',
  unsupported_title: 'Detected format: {k}',
  unsupported_binaryformatter: 'This save was serialized with BinaryFormatter. Safe reading of this format (without executing anything) is coming in a later phase. For now you can inspect the bytes.',
  unsupported_encrypted: 'The data looks encrypted. Entering an AES key is coming in phase 2. For now you can inspect the bytes.',
  unsupported_generic: 'This format can’t be opened as a tree yet. For now you can inspect the bytes.',
  issues: 'Problems', errors: 'errors', warnings: 'warnings', warning: 'warning', no_issues: 'Valid JSON',
  more_issues: '… and {n} more', line_col: 'line {l}, col {c}', goto: 'Go',
  partial_tree: 'The file has an error on line {l}. Content is shown up to that point. Fix it in the Text tab.',
  nonstandard_note: 'Non-standard JSON: readable, but some programs will reject it.',
  e_empty: 'The file is empty', e_unexpected_end: 'The file ends too early (something is not closed)',
  e_unexpected_char: 'Unexpected character “{x}”', e_expected_key: 'Expected a quoted key, found “{x}”',
  e_expected_colon: 'Missing “:” after the key (found “{x}”)', e_expected_comma_obj: 'Missing comma or “}” (found “{x}”)',
  e_expected_comma_arr: 'Missing comma or “]” (found “{x}”)', e_unterminated_string: 'Unterminated string: closing quote missing',
  e_newline_in_string: 'Line break inside a string', e_bad_escape: 'Invalid \\u escape sequence',
  e_bad_number: 'Malformed number', e_trailing: 'Content after the end of the JSON (“{x}”)',
  e_unterminated_comment: 'Unterminated /* comment',
  e_missing_comma_eol: 'Missing comma at the end of this line',
  w_comment: 'Comment (not standard JSON)', w_trailing_comma: 'Trailing comma',
  w_single_quote: 'Single quotes', w_unquoted_key: 'Unquoted key', w_nan: 'NaN / Infinity (Newtonsoft accepts it)',
  w_plus: 'Number with a leading “+”', w_hex: 'Hexadecimal number', w_leading_zero: 'Number with leading zeros',
  w_number_dot: 'Number with a leading or trailing dot', w_bad_escape: 'Unknown escape in a string',
  w_line_continuation: 'String split across lines', w_control_char: 'Tab or control character inside a string',
  details: 'Details', path: 'Path', copy_path: 'Copy path', copy: 'Copy', copied: 'Copied',
  type: 'Type', t0: 'null', t1: 'boolean', t2: 'boolean', t3: 'number', t4: 'string', t5: 'array', t6: 'object',
  children_n: '{n} items', props_n: '{n} properties', size: 'Size', at_line: 'Line {l}, col {c}',
  key: 'Key', rename: 'Rename', value: 'Value', apply: 'Apply', revert: 'Revert',
  delete: 'Delete', delete_confirm: 'Delete “{k}”?', add_prop: 'Add property', add_item: 'Add item',
  new_key: 'Key name', new_value_json: 'Value (JSON)', add: 'Add',
  edit_json: 'Edit as JSON', view_table: 'View as table', embedded_json: 'View embedded JSON',
  embedded_title: 'JSON stored inside a string', embedded_invalid: 'The string is not valid JSON',
  goto_ref: 'Go to object $id {r}', ref_missing: '$id {r} not found', newtonsoft_type: 'C# type ($type)',
  select_node: 'Select a node to see its details',
  readonly_error: 'Fix the syntax error to enable editing.',
  big_value: 'Value too large to edit here',
  invalid_number: 'Invalid number', invalid_json: 'Invalid JSON: {m} (line {l}, col {c})',
  err_dup_key: 'A property with that key already exists', err_invalid_value: 'The value is not valid JSON',
  err_cannot_edit: 'This node can’t be edited',
  root: 'root',
  m_copy_jsonpath: 'Copy JSONPath', m_copy_csharp: 'Copy C#-style path', m_copy_selecttoken: 'Copy for SelectToken',
  m_copy_value: 'Copy value', m_copy_json: 'Copy formatted JSON', m_expand_all: 'Expand all', m_collapse_all: 'Collapse all',
  m_too_big: 'Too large to expand everything',
  table_none: 'Select an array of objects and press “View as table”.',
  table_rows: '{n} rows', table_col_value: '(value)', open_in_tree: 'Show in tree',
  text_apply: 'Apply text changes', text_discard: 'Discard', text_readonly: 'Large file: read-only view',
  text_modified: 'You edited the text', text_invalid: 'The text has errors, but you can still apply it',
  unsaved_title: 'Unsaved changes', unsaved_msg: '“{n}” has unsaved changes. What do you want to do?',
  discard: 'Discard changes', cancel: 'Cancel', close: 'Close',
  saved_backup: 'Saved. Original backed up to {b}', saved_ok: 'Saved', save_failed: 'Could not save: {e}',
  open_failed: 'Could not open: {e}', web_download: 'Downloaded as {n}',
  format_comments: 'Formatting removes comments. You can undo it with Ctrl+Z.',
  shortcuts: 'Shortcuts', sc_list: 'Ctrl+O open · Ctrl+S save · Ctrl+F search · F3 next · Ctrl+Z / Ctrl+Y undo and redo · ←→ collapse and expand · F2 rename · Del delete',
};

export type TKey = keyof Dict;
const dicts: Record<Lang, Dict> = { es, en };

export function translate(lang: Lang, key: string, vars?: Record<string, string | number>): string {
  let s = (dicts[lang] as Record<string, string>)[key] ?? (dicts.es as Record<string, string>)[key] ?? key;
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.split('{' + k + '}').join(String(v));
  return s;
}

export const LangCtx = createContext<Lang>('es');
export function useT() {
  const lang = useContext(LangCtx);
  return (key: TKey | string, vars?: Record<string, string | number>) => translate(lang, key, vars);
}
