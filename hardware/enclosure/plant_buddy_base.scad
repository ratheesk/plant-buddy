// Plant Buddy: round base that the glass vase sits on
// OpenSCAD 2021.01+
//
// Top view (origin = vase centre, +y = back):
//
//           .----------------------.
//           |[TP4056]  wire o       '.
//     flat  |                         \
//     side  |+--------+ +---+          |
//   switch ->|sw (LED) | |18 |          |
//           ||perfbrd | |650|          |
//           ||[ESP32] | |   |          |
//           |+--------+ +---+          /
//           |                        .'
//           '----------------------'
//
// The hardware is fixed (nothing desoldered). The perfboard's switch edge
// sits against the flat side, so the slide switch lever pokes straight out
// through a slot: no extra parts. The flat is just outside the vase, which
// puts the LED ~17 mm from the vase centre (still well under the glass).
// The LED shines up through a window in the tray into the vase. The touch
// wire comes up through the tray right beside the glass.
//
// Parts:
//   "assembly"  everything + vase outline + ghost components (preview)
//   "layout"    base + ghost components, no top
//   "base"      print upright in WHITE / NATURAL PLA or PETG (the wall glows)
//   "top"       print upright (flat underside on the bed), any colour
//   "window"    1 mm disc for the light window: clear PETG / natural PLA
//
// Values marked (MEASURE) are estimates from photos; see MEASUREMENTS.md.

part = "assembly";

/* ---------- vase ---------- */
pot_d_bot = 68;             // vase diameter at the very bottom (measured 6.8 cm)
pot_circ  = 215;            // vase circumference 8 mm up (measured 21.5 cm)
pot_d     = pot_circ / PI;  // = 68.4 mm diameter at the top of the tray
pot_clear = 1.0;            // radial clearance in the tray
rim_h     = 8;              // tray depth: the vase sits 8 mm down in the top

/* ---------- shell ---------- */
D        = 130;           // outer diameter
wall     = 2.0;
floor_t  = 2.0;
top_t    = 3.0;           // top plate under the vase
flat_rim = 2.0;           // tray wall left between the vase and the flat
flat_in  = pot_d/2 + pot_clear + flat_rim - wall;   // centre to INNER face of the flat
$fn      = 128;

R_in  = D/2 - wall;

/* ---------- components (MEASURE) ---------- */
pb      = [40, 60, 1.6];
standoff_h = 5.0;         // floor to perfboard underside: room for solder joints and wires
pb_hole_inset = 2.2;
pb_hole_d  = 2.0;

// on-board positions, x from the switch edge, y from the USB edge
usb_xy  = [17, 3];
led_xy  = [17.5, 33.5];
led_h   = 30;             // LED top above the board top (measured ~30)
sw_y    = 37;             // switch lever centre from board front edge
sw_z    = 4.5;            // lever centre above board top
sw_body_over = 0.5;       // switch body sticks out past the board edge by this
sw_lever = [4, 2, 2];     // lever length (sticking out), width (y), height (z)
sw_travel = 3;            // lever throw, end to end
touch_xy= [31, 42];

led_gap  = 1.5;           // LED tip to the plate underside (lets the top twist freely)
IH       = standoff_h + pb[2] + led_h + led_gap;   // interior height, floor top to plate underside

holder     = [21.5, 77, 20];
holder_fit = 0.5;
holder_gap = 3.0;

tp      = [28, 21, 1.6];  // measured ~28 x 21
tp_pad  = 2.0;
tp_usb  = [10, 4.5];
tp_y0   = 29;             // TP4056 board edge (back side, past the perfboard), world y

wire_d  = 3.5;
wire_r  = pot_d/2 + pot_clear + wire_d/2 + 0.5;  // touch wire hole: ~1 mm from the glass
wire_a  = 95;             // ...and angle (deg): between the TP4056 and the battery holder
wire_xy = [wire_r*cos(wire_a), wire_r*sin(wire_a)];

// LED light window in the tray, straight above the LED
win_d      = 8;           // hole at the top surface
win_flare  = 16;          // hole at the underside (tolerates a few mm position error)
win_disc_d = 16;          // recess for the clear window disc
win_disc_t = 1.0;

// support pillars [x, y, has_lock]: they carry the vase; the 4 lock pillars
// carry a mushroom head that twist-locks the top (all in the thick tray ring)
pillars = [
    [0.5, 31.5, 0], [  0, -38, 0],    // just past the perfboard ends, under the vase edge
    [-30,  -38, 0],                   // (x -24..-11 in front of the board kept clear for the ESP32 USB cable)
    [37.5,   0, 0], [37.5,  25, 0], [37.5, -25, 0],   // past the battery holder
    [ 20,  -46, 0], [ 20,  46, 0],    // past the battery holder ends
    [ 50,   30, 1], [ 50, -30, 1],
    [-28,  -50, 1], [  2,  55, 1],
];
pillar_d = 8;

/* ---------- twist lock (keyhole) ---------- */
// Put the top on turned lock_twist degrees CLOCKWISE (seen from above), so the
// heads drop through the wide ends of the slots, then twist it ANTICLOCKWISE
// until the flats line up: the heads slide under a 45 deg ledge in the top.
lock_twist = 12;          // degrees
neck_d     = 4;
head_d     = 7;           // 45 deg cone from neck_d to head_d, then a flat top
head_h     = 1;
lock_lip   = 2;           // ledge thickness in the top (under the heads)
lock_clear = 0.3;         // radial clearance in the slots

/* ---------- derived ---------- */
pb_x0     = -flat_in + sw_body_over;         // board switch edge: switch body against the flat
pb_y0     = -led_xy[1];                      // LED on the y = 0 line
board_z   = standoff_h + pb[2];
led_pos   = [pb_x0 + led_xy[0], pb_y0 + led_xy[1]];
holder_x0 = pb_x0 + pb[0] + holder_gap;
holder_w  = holder[0] + 2*holder_fit;
holder_l  = holder[1] + 2*holder_fit;
tp_yc     = tp_y0 + tp[1]/2;

sw_wy     = pb_y0 + sw_y;                    // lever centre, world y
sw_wz     = board_z + sw_z;                  // lever centre, world z
lever_x1  = pb_x0 - sw_body_over;            // where the lever leaves the switch body
lever_x0  = lever_x1 - sw_lever[0];          // lever tip
sw_slot   = [sw_travel + sw_lever[1] + 0.6, sw_lever[2] + 0.6];   // lever slot (y, z)

echo(str("LED at ", led_pos, "  (", norm(led_pos), " mm from vase centre)"));
echo(str("Switch lever sticks out ", sw_lever[0] - wall, " mm past the flat"));
echo(str("Base: Ø", D, " x ", floor_t + IH + top_t + rim_h, " mm tall"));

/* ---------- 2D profile: circle with the control flat ---------- */
module profile(off = 0) {
    intersection() {
        circle(r = R_in + off);
        translate([-flat_in - off, -D]) square([2*D, 2*D]);
    }
}

module rslot(w, h, depth) {
    // rounded slot centred on the origin, extruded along +X
    rr = min(w, h) / 2;
    rotate([0, 90, 0]) hull()
        for (y = [-w/2 + rr, w/2 - rr], z = [-h/2 + rr, h/2 - rr])
            translate([-z, y, 0]) cylinder(r = rr, h = depth, $fn = 32);
}

/* ---------- base ---------- */
module base() {
    difference() {
        union() {
            difference() {
                translate([0, 0, -floor_t]) linear_extrude(IH + floor_t) profile(wall);
                linear_extrude(IH + 1) profile(0);
            }
            intersection() {
                linear_extrude(IH) profile(0);
                union() {
                    perf_standoffs();
                    holder_cradle();
                    tp_cradle();
                    for (p = pillars) translate([p[0], p[1], 0])
                        cylinder(d = pillar_d, h = IH, $fn = 32);
                }
            }
            for (p = pillars) if (p[2]) translate([p[0], p[1], IH - 0.01]) lock_post();
        }
        // switch lever slot through the flat
        translate([-flat_in - wall - 1, sw_wy - sw_slot[0]/2, sw_wz - sw_slot[1]/2])
            cube([wall + 2, sw_slot[0], sw_slot[1]]);
        // TP4056 USB-C (flat)
        translate([-flat_in - wall - 1, tp_yc, tp_pad + tp[2] + 1.6])
            rslot(tp_usb[0], tp_usb[1], wall + 2);
        translate([-flat_in - wall - 0.01, tp_yc, tp_pad + tp[2] + 1.6])
            rotate([0, 90, 0]) linear_extrude(height = 0.8, scale = 0.85)
                offset(r = 1) square([tp_usb[1], tp_usb[0]], center = true);
        // labels on the flat
        translate([-flat_in - wall + 0.5, sw_wy, sw_wz + 6])
            rotate([90, 0, -90]) linear_extrude(1)
                text("POWER", size = 3, halign = "center", valign = "center");
        translate([-flat_in - wall + 0.5, tp_yc, tp_pad + tp[2] + 1.6 + 6])
            rotate([90, 0, -90]) linear_extrude(1)
                text("CHARGE", size = 3, halign = "center", valign = "center");
        // rubber-foot pockets
        for (f = [[40, 30], [40, -30], [-22, 42], [-22, -42]]) translate([f[0], f[1], -floor_t - 0.01])
            cylinder(d = 10.5, h = 0.8, $fn = 40);
    }
}

module perf_standoffs() {
    for (x = [pb_hole_inset, pb[0] - pb_hole_inset],
         y = [pb_hole_inset, pb[1] - pb_hole_inset])
        translate([pb_x0 + x, pb_y0 + y, 0]) {
            cylinder(d = 5.5, h = standoff_h, $fn = 32);
            cylinder(d = pb_hole_d - 0.5, h = standoff_h + pb[2] + 1.2, $fn = 16);
        }
}

module holder_cradle() {
    t = 1.6; h = 6; a = 8;
    translate([holder_x0, -holder_l/2, 0])
        for (c = [[0,0,0], [1,0,90], [1,1,180], [0,1,270]])
            translate([c[0]*holder_w, c[1]*holder_l, 0]) rotate([0, 0, c[2]])
                translate([-t, -t, 0]) union() { cube([a + t, t, h]); cube([t, a + t, h]); }
}

module tp_cradle() {
    w = tp[1] + 0.6;
    translate([-flat_in, tp_yc - w/2, 0]) {
        cube([tp[0], w, tp_pad]);
        for (y = [-1.2, w]) translate([0, y, 0]) cube([tp[0], 1.2, tp_pad + 1.5]);
        translate([tp[0] + 0.4, -1.2, 0]) cube([1.2, w + 2.4, tp_pad + 1.5]);
    }
}

/* ---------- twist lock ---------- */
cone_h = (head_d - neck_d) / 2;

module lock_post() {
    // mushroom head on a lock pillar (45 deg underside: prints without supports)
    cylinder(d = neck_d, h = lock_lip + 0.2 + 0.01, $fn = 32);
    translate([0, 0, lock_lip + 0.2]) cylinder(d1 = neck_d, d2 = head_d, h = cone_h, $fn = 32);
    translate([0, 0, lock_lip + 0.2 + cone_h]) cylinder(d = head_d, h = head_h, $fn = 32);
}

// the three stacked pieces of the slot cut (hulled piece by piece along the arc)
module lock_key(i) {
    c = 2*lock_clear;
    if (i == 0) translate([0, 0, -0.01]) cylinder(d = neck_d + c, h = lock_lip + 0.02, $fn = 24);
    if (i == 1) translate([0, 0, lock_lip]) cylinder(d1 = neck_d + c, d2 = head_d + c, h = cone_h, $fn = 24);
    if (i == 2) translate([0, 0, lock_lip + cone_h - 0.01]) cylinder(d = head_d + c, h = head_h + 0.7, $fn = 24);
}

module lock_slot(p) {
    phi = atan2(p[1], p[0]);
    r   = norm([p[0], p[1]]);
    st  = 2;
    translate([0, 0, IH]) {
        // arc slot: head is here when locked (phi), entry end at phi + lock_twist
        for (i = [0 : 2], a = [0 : st : lock_twist - st]) hull() {
            rotate([0, 0, phi + a])      translate([r, 0, 0]) lock_key(i);
            rotate([0, 0, phi + a + st]) translate([r, 0, 0]) lock_key(i);
        }
        // entry hole the head drops through
        rotate([0, 0, phi + lock_twist]) translate([r, 0, -0.01])
            cylinder(d = head_d + 2*lock_clear, h = lock_lip + cone_h + head_h + 0.7, $fn = 32);
    }
}

/* ---------- top (tray the vase sits in) ---------- */
module top() {
    difference() {
        union() {
            translate([0, 0, IH]) linear_extrude(top_t) profile(wall);
            translate([0, 0, IH + top_t - 0.01]) linear_extrude(rim_h) profile(wall);
        }
        // tapered pocket that follows the vase (68 mm at the bottom, 68.4 mm 8 mm up)
        translate([0, 0, IH + top_t])
            cylinder(d1 = pot_d_bot + 2*pot_clear, d2 = pot_d + 2*pot_clear, h = rim_h + 0.01);
        translate([0, 0, IH + top_t + rim_h - 0.01]) cylinder(d = pot_d + 2*pot_clear, h = 1);
        for (p = pillars) if (p[2]) lock_slot(p);
        // touch wire, right beside the vase
        translate([wire_xy[0], wire_xy[1], IH - 1]) cylinder(d = wire_d, h = top_t + rim_h + 2, $fn = 24);
        // LED light window
        translate([led_pos[0], led_pos[1], IH - 0.01]) {
            cylinder(d1 = win_flare, d2 = win_d, h = top_t - win_disc_t + 0.02, $fn = 48);
            translate([0, 0, top_t - win_disc_t]) cylinder(d = win_disc_d, h = win_disc_t + 1, $fn = 64);
        }
        // label on the wide side of the rim
        translate([(pot_d/2 + pot_clear + D/2) / 2, 0, IH + top_t + rim_h - 0.6])
            rotate([0, 0, 90]) linear_extrude(1)
                text("plant buddy", size = 5, halign = "center", valign = "center");
    }
}

module window() {
    cylinder(d = win_disc_d - 0.3, h = win_disc_t, $fn = 64);
}

/* ---------- ghosts ---------- */
module ghosts() {
    color("green", 0.6) translate([pb_x0, pb_y0, standoff_h]) cube(pb);
    color("dimgray", 0.85) translate([pb_x0 + usb_xy[0] - 9, pb_y0 + usb_xy[1] + 0.8, board_z]) {
        cube([18, 22.5, 12]);
        translate([4.5, -0.8, 12]) color("silver") cube([9, 7.5, 3.2]);
    }
    color("white", 0.8) translate([led_pos[0], led_pos[1], board_z]) {
        cylinder(d = 0.6, h = led_h - 8.6, $fn = 8);
        translate([0, 0, led_h - 8.6]) { cylinder(d = 5, h = 6, $fn = 24); translate([0, 0, 6]) sphere(d = 5, $fn = 24); }
    }
    color("red", 0.8) translate([pb_x0 + touch_xy[0] - 5.5, pb_y0 + touch_xy[1] - 7.5, board_z]) cube([11, 15, 1.6]);
    color("silver") translate([lever_x1, sw_wy - 4.3, board_z]) cube([3.6, 8.6, 4.5 + sw_z - 2.25]);
    color("black")  translate([lever_x0, sw_wy - sw_lever[1]/2, sw_wz - sw_lever[2]/2]) cube(sw_lever);
    translate([holder_x0 + holder_fit, -holder[1]/2, 0]) {
        color("black", 0.6) cube([holder[0], holder[1], 12]);
        color("yellowgreen", 0.85) translate([holder[0]/2, 6, holder[2] - 9.25]) rotate([-90, 0, 0]) cylinder(d = 18.5, h = 65, $fn = 32);
    }
    color("royalblue", 0.85) translate([-flat_in + 0.3, tp_y0, tp_pad]) {
        cube(tp);
        translate([-0.8, tp[1]/2 - 4.5, tp[2]]) color("silver") cube([7.5, 9, 3.2]);
    }
}

module pot_ghost() {
    color("lightcyan", 0.3) translate([0, 0, IH + top_t + 0.2])
        cylinder(d1 = pot_d_bot, d2 = pot_d_bot + (pot_d - pot_d_bot) * 110 / rim_h, h = 110);
}

/* ---------- output ---------- */
if (part == "assembly") {
    color("#f4f1e8") base();
    color("#d9d4c5") top();
    color("white", 0.7) translate([led_pos[0], led_pos[1], IH + top_t - win_disc_t]) window();
    pot_ghost();
    ghosts();
} else if (part == "layout") {
    color("#f4f1e8") base();
    ghosts();
} else if (part == "base") {
    translate([0, 0, floor_t]) base();
} else if (part == "top") {
    translate([0, 0, -IH]) top();
} else if (part == "window") {
    window();
}
