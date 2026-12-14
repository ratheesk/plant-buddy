include <../plant_buddy_base.scad>
// view-from-front-of-flat: u = -y, v = z, w = x ; view-from-front(-y): u = x, v = z, w = y
Mf = [[0,-1,0,0],[0,0,1,0],[1,0,0,0],[0,0,0,1]];
Ms = [[1,0,0,0],[0,0,1,0],[0,1,0,0],[0,0,0,1]];
module both() { base(); top(); }
if (view == "top_sil")    projection() both();
if (view == "top_rim")    projection(cut = true) translate([0, 0, -(IH + top_t + 4)]) top();
if (view == "front_sil")  projection() multmatrix(Mf) both();
if (view == "front_cut")  projection(cut = true) translate([0, 0, flat_in + wall/2]) multmatrix(Mf) both();
if (view == "front_ghost") projection() multmatrix(Mf) intersection() { ghosts(); translate([-200, -200, -50]) cube([200 - flat_in - 0.01, 400, 200]); }
if (view == "side_sil")   projection() multmatrix(Ms) both();
if (view == "side_cut")   projection(cut = true) multmatrix(Ms) both();
if (view == "side_ghost") projection(cut = true) multmatrix(Ms) ghosts();
if (view == "floor_cut")  projection(cut = true) translate([0, 0, -3]) base();
if (view == "floor_ghost") projection() ghosts();
if (view == "under_cut")  mirror([1, 0, 0]) projection(cut = true) translate([0, 0, -(IH + 0.5)]) top();
if (view == "under_cav")  mirror([1, 0, 0]) projection(cut = true) translate([0, 0, -(IH + lock_lip + cone_h + 0.3)]) top();
if (view == "under_sil")  mirror([1, 0, 0]) projection() top();
