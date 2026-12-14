"""Build Parts-Order.xlsx for Plant Buddy + Touch Light + Touch Plant Lamp (Uno).

    py docs/make_order_sheet.py

Edit ITEMS below (quantities, prices, links) and re-run.
"""
import os

from openpyxl import Workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "Parts-Order.xlsx")

L = {
    "esp": "https://tronic.lk/product/supermini-esp32-c3-dev-board-type-c-wifi-bluetooth-iot",
    "tp": "https://tronic.lk/product/tp4056-5v-1a-type-c-18650-lithium-battery-charging-modu",
    "bat": "https://tronic.lk/product/18650-button-top-3-7v-2300ma-li-ion-rechargeable-batter",
    "hold": "https://tronic.lk/product/battery-holder-case-for-1x18650",
    "ttp": "https://tronic.lk/product/ttp223-1-channel-red-digital-capacitive-touch-sensor-mo",
    "led": "https://tronic.lk/product/led-5mm-rgb-clear-common-anode-normal",
}

# item, code, Plant Buddy qty, Touch Light qty, Uno Lamp qty, order qty, unit price (None = unknown), link, note
ITEMS = [
    ("SuperMini ESP32-C3 Dev Board Type-C", "MD0929", 1, 0, 0, 1, 850, L["esp"], ""),
    ("Arduino Uno (with USB cable)", "", 0, 0, 1, 1, None, "", "Find on tronic.lk"),
    ("5V boost module (USB-A output, or MT3608)", "", 0, 0, 1, 1, None, "", "MT3608: set to 5.0 V before connecting!"),
    ("TTP223 1-Channel (Red) Touch Sensor Module", "MD0679", 1, 1, 0, 3, 60, L["ttp"], "1 spare (Uno uses CapacitiveSensor instead)"),
    ("TP4056 Type-C Charging Module (With Protection)", "MD0744", 1, 1, 1, 3, 120, L["tp"], ""),
    ("18650 Button Top 3.7V 2300mAh Li-ion Battery", "BA0250", 1, 1, 1, 3, 300, L["bat"], ""),
    ("Battery Holder Case for 1x18650", "BA0039", 1, 1, 1, 3, 50, L["hold"], ""),
    ("LED 5mm RGB Clear Common Anode", "LE0015", 1, 1, 1, 6, 20, L["led"], "3 spares. Touch Light uses one leg only"),
    ("Resistor 150 Ω (1/4 W)", "", 1, 1, 2, 6, None, "", "PB: red · TL: green · Uno: green + blue"),
    ("Resistor 68 Ω (1/4 W)", "", 2, 0, 0, 4, None, "", "PB: green + blue"),
    ("Resistor 220 Ω (1/4 W)", "", 0, 0, 1, 2, None, "", "Uno: red"),
    ("Resistor 1 MΩ (1/4 W)", "", 0, 0, 1, 2, None, "", "Uno: capacitive touch (D4 → D2)"),
    ("Resistor 100 kΩ (1/4 W)", "", 2, 0, 0, 4, None, "", "PB: battery divider (optional)"),
    ("Mini slide switch SS12D00", "", 1, 1, 1, 3, None, "", "Power switch"),
    ("Perfboard (small)", "", 1, 1, 0, 2, None, "", ""),
    ("Breadboard (400 or 830 point)", "", 0, 0, 1, 1, None, "", "Uno project + testing"),
    ("Male header pins (40-pin strip)", "", 1, 0, 0, 1, None, "", "For ESP32-C3"),
    ("Jumper wires (M-M) / hook-up wire", "", 1, 1, 1, 1, None, "", ""),
    ("Bare copper wire (plant electrode)", "", 1, 0, 1, 1, None, "", "~1 m covers both plant projects"),
]

HEAD = ["#", "Item", "Code", "Plant Buddy qty", "Touch Light qty", "Uno Plant Lamp qty", "Order qty",
        "Unit price (Rs.)", "Line total (Rs.)", "Product link", "Note"]


def main():
    hfill = PatternFill("solid", fgColor="2F9E44")
    hfont = Font(bold=True, color="FFFFFF")
    border = Border(bottom=Side(style="thin", color="D1D5DB"))
    todo = PatternFill("solid", fgColor="FFF4E5")

    wb = Workbook()
    ws = wb.active
    ws.title = "Order list"
    ws["A1"] = "Plant Buddy + Touch Light + Touch Plant Lamp (Uno) — parts order (tronic.lk)"
    ws["A1"].font = Font(bold=True, size=14)
    ws["A2"] = "Order qty includes spares. Orange rows = price/link still to find."
    ws["A2"].font = Font(italic=True, color="6B7280")

    r0 = 4
    for c, h in enumerate(HEAD, 1):
        cell = ws.cell(r0, c, h)
        cell.fill, cell.font = hfill, hfont
        cell.alignment = Alignment(vertical="center", wrap_text=True)

    for i, (name, code, pb, tl, uno, oq, price, link, note) in enumerate(ITEMS, 1):
        r = r0 + i
        for c, v in enumerate([i, name, code, pb, tl, uno, oq], 1):
            ws.cell(r, c, v)
        if price is not None:
            ws.cell(r, 8, price)
        ws.cell(r, 9, f'=IF(H{r}="","",G{r}*H{r})')
        if link:
            c = ws.cell(r, 10, "LINK")
            c.hyperlink = link
            c.font = Font(color="1971C2", underline="single")
        ws.cell(r, 11, note)
        for c in range(1, 12):
            ws.cell(r, c).border = border
            if price is None:
                ws.cell(r, c).fill = todo
        for c in (8, 9):
            ws.cell(r, c).number_format = "#,##0"

    last = r0 + len(ITEMS)
    tr = last + 2
    ws.cell(tr, 8, "Total (priced items)").font = Font(bold=True)
    t = ws.cell(tr, 9, f"=SUM(I{r0 + 1}:I{last})")
    t.font, t.number_format = Font(bold=True), "#,##0"

    for i, w in enumerate([4, 46, 9, 11, 11, 11, 9, 11, 12, 10, 44], 1):
        ws.column_dimensions[get_column_letter(i)].width = w
    ws.row_dimensions[r0].height = 32
    ws.freeze_panes = ws.cell(r0 + 1, 3)
    ws.auto_filter.ref = f"A{r0}:K{last}"

    wb.save(OUT)
    print("saved", OUT)


if __name__ == "__main__":
    main()
