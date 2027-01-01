type Cell = string | number;
type Sheet = { name: string; widths: number[]; rows: Cell[][] };

// XLSX uses a ZIP container. Store UTF-8 XML without compression or remote services.
function archive(files: Record<string, string>) {
  const enc = new TextEncoder();
  const parts: BlobPart[] = [];
  const directory: BlobPart[] = [];
  let offset = 0, size = 0;
  const header = (length: number, signature: number) => {
    const view = new DataView(new ArrayBuffer(length));
    view.setUint32(0, signature, true);
    return view;
  };
  for (const [path, xml] of Object.entries(files)) {
    const name = enc.encode(path), data = enc.encode(xml);
    let crc = -1;
    for (const byte of data) {
      crc ^= byte;
      for (let k = 0; k < 8; k++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
    }
    const local = header(30, 0x04034b50), central = header(46, 0x02014b50);
    local.setUint16(4, 20, true);
    local.setUint16(12, 33, true);
    local.setUint32(14, ~crc, true);
    local.setUint32(18, data.length, true);
    local.setUint32(22, data.length, true);
    local.setUint16(26, name.length, true);
    central.setUint16(4, 20, true);
    new Uint8Array(central.buffer).set(new Uint8Array(local.buffer, 4), 6);
    central.setUint32(42, offset, true);
    parts.push(local.buffer, name, data);
    directory.push(central.buffer, name);
    offset += 30 + name.length + data.length;
    size += 46 + name.length;
  }
  const end = header(22, 0x06054b50);
  for (const pos of [8, 10]) end.setUint16(pos, directory.length / 2, true);
  end.setUint32(12, size, true);
  end.setUint32(16, offset, true);
  return new Blob([...parts, ...directory, end.buffer], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
}

function escapeXml(s: string) {
  return s.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/g, "")
    .replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
}

export function workbook(sheets: Sheet[]) {
  const root = "http://schemas.openxmlformats.org/";
  const ns = root + "spreadsheetml/2006/main";
  const rel = root + "officeDocument/2006/relationships";
  const pkg = root + "package/2006/";
  const mime = "application/vnd.openxmlformats-officedocument.spreadsheetml.";
  const files: Record<string, string> = {};
  let types = "", links = "", names = "";
  sheets.forEach(({ name, widths, rows }, i) => {
    const id = i + 1, path = "worksheets/sheet" + id + ".xml";
    types += '<Override PartName="/xl/'+path+'" ContentType="'+mime+'worksheet+xml"/>';
    links += '<Relationship Id="r'+id+'" Type="'+rel+'/worksheet" Target="'+path+'"/>';
    names += '<sheet name="'+escapeXml(name)+'" sheetId="'+id+'" r:id="r'+id+'"/>';
    const cols = widths.map((w,j)=>'<col min="'+(j+1)+'" max="'+(j+1)+'" width="'+w+'" customWidth="1"/>').join("");
    const body = rows.map((row,r)=>'<row>'+row.map(value=>{
      if (typeof value === "number") {
        if (!Number.isFinite(value)) throw new Error("Invalid amount");
        return '<c s="'+(Number.isInteger(value)?1:2)+'"><v>'+value+'</v></c>';
      }
      if (value.length > 32767) throw new Error("Cell too long");
      return '<c t="inlineStr" s="'+(r===0?3:0)+'"><is><t xml:space="preserve">'+escapeXml(value)+'</t></is></c>';
    }).join("")+'</row>').join("");
    files["xl/"+path] = '<worksheet xmlns="'+ns+'"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>'+cols+'</cols><sheetData>'+body+'</sheetData></worksheet>';
  });
  files["[Content_Types].xml"] = '<Types xmlns="'+pkg+'content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="'+mime+'sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="'+mime+'styles+xml"/>'+types+'</Types>';
  files["_rels/.rels"] = '<Relationships xmlns="'+pkg+'relationships"><Relationship Id="r1" Type="'+rel+'/officeDocument" Target="xl/workbook.xml"/></Relationships>';
  files["xl/workbook.xml"] = '<workbook xmlns="'+ns+'" xmlns:r="'+rel+'"><sheets>'+names+'</sheets></workbook>';
  files["xl/_rels/workbook.xml.rels"] = '<Relationships xmlns="'+pkg+'relationships">'+links+'<Relationship Id="styles" Type="'+rel+'/styles" Target="styles.xml"/></Relationships>';
  files["xl/styles.xml"] = '<styleSheet xmlns="'+ns+'"><fonts count="2"><font/><font><b/><color rgb="FFFFFFFF"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF162D59"/></patternFill></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="4"><xf applyAlignment="1"><alignment wrapText="1" vertical="top"/></xf><xf numFmtId="3" applyNumberFormat="1"/><xf numFmtId="4" applyNumberFormat="1"/><xf fontId="1" fillId="2" applyFont="1" applyFill="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';
  return archive(files);
}
