// SPDX-License-Identifier: MIT
// Embind bridge for upstream FEMM 5.0 (libfemm + tangle_lib).
// Lives outside third_party/femm-qt so upstream C++ remains completely unmodified.

#include <emscripten/bind.h>
#include <emscripten/val.h>

#include <algorithm>
#include <cmath>
#include <cstdio>
#include <fstream>
#include <memory>
#include <sstream>
#include <string>
#include <sys/stat.h>
#include <vector>

#include "build_info.h"
#include "tangle_mesh.h"
#include "document.h"
#include "mag_document.h"
#include "elec_document.h"
#include "heat_document.h"
#include "curr_document.h"
#include "results_doc.h"
#include "elec_results_doc.h"
#include "heat_results_doc.h"
#include "curr_results_doc.h"
#include "dxf_io.h"
#include "femm_makeabc.h"

using emscripten::val;

namespace {

static const char* kWorkDir = "/work";

void ensureWorkDir() {
    ::mkdir(kWorkDir, 0755);
}

bool writeTextFile(const std::string& path, const std::string& content) {
    std::ofstream out(path, std::ios::binary | std::ios::trunc);
    if (!out) return false;
    out.write(content.data(), static_cast<std::streamsize>(content.size()));
    return static_cast<bool>(out);
}

std::string readTextFile(const std::string& path) {
    std::ifstream in(path, std::ios::binary);
    if (!in) return "";
    std::ostringstream ss;
    ss << in.rdbuf();
    return ss.str();
}

std::string physicsExt(int physics) {
    switch (physics) {
        case 0: return ".fem";
        case 1: return ".fee";
        case 2: return ".feh";
        case 3: return ".fec";
        default: return ".fem";
    }
}

std::string resultsExt(int physics) {
    switch (physics) {
        case 0: return ".ans";
        case 1: return ".res";
        case 2: return ".anh";
        case 3: return ".anc";
        default: return ".ans";
    }
}

template <typename T>
val toFloat32Array(const std::vector<T>& data) {
    val arr = val::global("Float32Array").new_(data.size());
    if (!data.empty()) {
        std::vector<float> tmp(data.size());
        for (size_t i = 0; i < data.size(); ++i) tmp[i] = static_cast<float>(data[i]);
        arr.call<void>("set", val(emscripten::typed_memory_view(tmp.size(), tmp.data())));
    }
    return arr;
}

val toFloat32ArrayDirect(const std::vector<float>& data) {
    val arr = val::global("Float32Array").new_(data.size());
    if (!data.empty()) {
        arr.call<void>("set", val(emscripten::typed_memory_view(data.size(), data.data())));
    }
    return arr;
}

val toFloat64Array(const std::vector<double>& data) {
    val arr = val::global("Float64Array").new_(data.size());
    if (!data.empty()) {
        arr.call<void>("set", val(emscripten::typed_memory_view(data.size(), data.data())));
    }
    return arr;
}

val toInt32Array(const std::vector<int32_t>& data) {
    val arr = val::global("Int32Array").new_(data.size());
    if (!data.empty()) {
        arr.call<void>("set", val(emscripten::typed_memory_view(data.size(), data.data())));
    }
    return arr;
}

val ccomplexObj(const CComplex& c) {
    val o = val::object();
    o.set("re", c.re);
    o.set("im", c.im);
    return o;
}

CComplex readComplex(const val& v, double defRe = 0.0, double defIm = 0.0) {
    if (v.isUndefined() || v.isNull()) return CComplex(defRe, defIm);
    if (v.typeOf().as<std::string>() == "number") return CComplex(v.as<double>(), 0.0);
    double r = v["re"].isUndefined() ? defRe : v["re"].as<double>();
    double i = v["im"].isUndefined() ? defIm : v["im"].as<double>();
    return CComplex(r, i);
}

double getDouble(const val& obj, const char* key, double def = 0.0) {
    val v = obj[key];
    return (v.isUndefined() || v.isNull()) ? def : v.as<double>();
}

int getInt(const val& obj, const char* key, int def = 0) {
    val v = obj[key];
    return (v.isUndefined() || v.isNull()) ? def : v.as<int>();
}

bool getBool(const val& obj, const char* key, bool def = false) {
    val v = obj[key];
    return (v.isUndefined() || v.isNull()) ? def : v.as<bool>();
}

std::string getString(const val& obj, const char* key, const std::string& def = "") {
    val v = obj[key];
    return (v.isUndefined() || v.isNull()) ? def : v.as<std::string>();
}

// --- Common geometry export/import helpers ---

void exportBaseDocument(const DocumentBase& doc, val& out) {
    out.set("physics", doc.physicsType());
    out.set("problemType", doc.ProblemType);
    out.set("coords", doc.Coords);
    out.set("lengthUnits", doc.LengthUnits);
    out.set("depth", doc.Depth);
    out.set("precision", doc.Precision);
    out.set("minAngle", doc.MinAngle);
    out.set("smartMesh", doc.SmartMesh != 0);
    out.set("extRo", doc.extRo);
    out.set("extRi", doc.extRi);
    out.set("extZo", doc.extZo);
    out.set("comment", doc.ProblemNote);

    val nodes = val::array();
    for (size_t i = 0; i < doc.nodelist.size(); ++i) {
        const auto& n = doc.nodelist[i];
        val o = val::object();
        o.set("x", n.x);
        o.set("y", n.y);
        o.set("boundaryMarker", n.BoundaryMarker);
        o.set("inConductor", n.InConductor);
        o.set("inGroup", n.InGroup);
        nodes.set(i, o);
    }
    out.set("nodes", nodes);

    val segs = val::array();
    for (size_t i = 0; i < doc.linelist.size(); ++i) {
        const auto& s = doc.linelist[i];
        val o = val::object();
        o.set("n0", s.n0);
        o.set("n1", s.n1);
        o.set("maxSideLength", s.MaxSideLength);
        o.set("boundaryMarker", s.BoundaryMarker);
        o.set("inConductor", s.InConductor);
        o.set("inGroup", s.InGroup);
        o.set("hidden", s.Hidden);
        segs.set(i, o);
    }
    out.set("segments", segs);

    val arcs = val::array();
    for (size_t i = 0; i < doc.arclist.size(); ++i) {
        const auto& a = doc.arclist[i];
        val o = val::object();
        o.set("n0", a.n0);
        o.set("n1", a.n1);
        o.set("arcLength", a.ArcLength);
        o.set("maxSideLength", a.MaxSideLength);
        o.set("boundaryMarker", a.BoundaryMarker);
        o.set("inConductor", a.InConductor);
        o.set("inGroup", a.InGroup);
        o.set("hidden", a.Hidden);
        arcs.set(i, o);
    }
    out.set("arcs", arcs);

    val labels = val::array();
    for (size_t i = 0; i < doc.blocklist.size(); ++i) {
        const auto& b = doc.blocklist[i];
        val o = val::object();
        o.set("x", b.x);
        o.set("y", b.y);
        o.set("blockType", b.BlockType);
        o.set("maxArea", b.MaxArea);
        o.set("inCircuit", b.InCircuit);
        o.set("magDir", b.MagDir);
        o.set("magDirFctn", b.MagDirFctn);
        o.set("inGroup", b.InGroup);
        o.set("turns", b.Turns);
        o.set("isExternal", b.IsExternal);
        o.set("isDefault", b.IsDefault);
        labels.set(i, o);
    }
    out.set("blockLabels", labels);
}

void importBaseDocument(const val& in, DocumentBase& doc) {
    doc.ProblemType = getInt(in, "problemType", 0);
    doc.Coords = getInt(in, "coords", 0);
    doc.LengthUnits = getInt(in, "lengthUnits", 1);
    doc.Depth = getDouble(in, "depth", 1.0);
    doc.Precision = getDouble(in, "precision", 1e-8);
    doc.MinAngle = getDouble(in, "minAngle", 30.0);
    doc.SmartMesh = getBool(in, "smartMesh", true) ? 1 : 0;
    doc.extRo = getDouble(in, "extRo", 0.0);
    doc.extRi = getDouble(in, "extRi", 0.0);
    doc.extZo = getDouble(in, "extZo", 0.0);
    doc.ProblemNote = getString(in, "comment", "");

    doc.nodelist.clear();
    val nodes = in["nodes"];
    if (!nodes.isUndefined()) {
        int len = nodes["length"].as<int>();
        doc.nodelist.reserve(len);
        for (int i = 0; i < len; ++i) {
            val n = nodes[i];
            FNode fn;
            fn.x = getDouble(n, "x", 0.0);
            fn.y = getDouble(n, "y", 0.0);
            fn.BoundaryMarker = getString(n, "boundaryMarker", "");
            fn.InConductor = getString(n, "inConductor", "");
            fn.InGroup = getInt(n, "inGroup", 0);
            doc.nodelist.push_back(fn);
        }
    }

    doc.linelist.clear();
    val segs = in["segments"];
    if (!segs.isUndefined()) {
        int len = segs["length"].as<int>();
        doc.linelist.reserve(len);
        for (int i = 0; i < len; ++i) {
            val s = segs[i];
            FSegment fs;
            fs.n0 = getInt(s, "n0", 0);
            fs.n1 = getInt(s, "n1", 0);
            fs.MaxSideLength = getDouble(s, "maxSideLength", -1.0);
            fs.BoundaryMarker = getString(s, "boundaryMarker", "");
            fs.InConductor = getString(s, "inConductor", "");
            fs.InGroup = getInt(s, "inGroup", 0);
            fs.Hidden = getBool(s, "hidden", false);
            doc.linelist.push_back(fs);
        }
    }

    doc.arclist.clear();
    val arcs = in["arcs"];
    if (!arcs.isUndefined()) {
        int len = arcs["length"].as<int>();
        doc.arclist.reserve(len);
        for (int i = 0; i < len; ++i) {
            val a = arcs[i];
            FArcSegment fa;
            fa.n0 = getInt(a, "n0", 0);
            fa.n1 = getInt(a, "n1", 0);
            fa.ArcLength = getDouble(a, "arcLength", 90.0);
            fa.MaxSideLength = getDouble(a, "maxSideLength", 10.0);
            fa.BoundaryMarker = getString(a, "boundaryMarker", "");
            fa.InConductor = getString(a, "inConductor", "");
            fa.InGroup = getInt(a, "inGroup", 0);
            fa.Hidden = getBool(a, "hidden", false);
            doc.arclist.push_back(fa);
        }
    }

    doc.blocklist.clear();
    val labels = in["blockLabels"];
    if (!labels.isUndefined()) {
        int len = labels["length"].as<int>();
        doc.blocklist.reserve(len);
        for (int i = 0; i < len; ++i) {
            val b = labels[i];
            FBlockLabel fb;
            fb.x = getDouble(b, "x", 0.0);
            fb.y = getDouble(b, "y", 0.0);
            fb.BlockType = getString(b, "blockType", "<None>");
            if (fb.BlockType.empty()) fb.BlockType = "<None>";
            fb.MaxArea = getDouble(b, "maxArea", 0.0);
            fb.InCircuit = getString(b, "inCircuit", "<None>");
            if (fb.InCircuit.empty()) fb.InCircuit = "<None>";
            fb.MagDir = getDouble(b, "magDir", 0.0);
            fb.MagDirFctn = getString(b, "magDirFctn", "");
            fb.InGroup = getInt(b, "inGroup", 0);
            fb.Turns = getInt(b, "turns", 1);
            fb.IsExternal = getBool(b, "isExternal", false);
            fb.IsDefault = getBool(b, "isDefault", false);
            doc.blocklist.push_back(fb);
        }
    }
}

// --- Parse Document (.fem / .fee / .feh / .fec -> JS object) ---

val parseDocument(int physics, const std::string& fileText) {
    ensureWorkDir();
    std::string path = std::string(kWorkDir) + "/parse_in" + physicsExt(physics);
    val res = val::object();
    if (!writeTextFile(path, fileText)) {
        res.set("ok", false);
        res.set("error", "Failed to write temporary document");
        return res;
    }

    val docObj = val::object();
    if (physics == 0) {
        MagDocument doc;
        if (!doc.OpenDocument(path)) {
            res.set("ok", false);
            res.set("error", "Failed to parse magnetics (.fem) file");
            return res;
        }
        exportBaseDocument(doc, docObj);
        docObj.set("frequency", doc.Frequency);
        docObj.set("acSolver", doc.ACSolver);
        docObj.set("prevSoln", doc.PrevSoln);
        docObj.set("prevType", doc.PrevType);

        val mats = val::array();
        for (size_t i = 0; i < doc.blockproplist.size(); ++i) {
            const auto& m = doc.blockproplist[i];
            val o = val::object();
            o.set("name", m.BlockName);
            o.set("muX", m.mu_x);
            o.set("muY", m.mu_y);
            o.set("hc", m.H_c);
            o.set("jRe", m.Jsrc.re);
            o.set("jIm", m.Jsrc.im);
            o.set("sigma", m.Cduct);
            o.set("lamD", m.Lam_d);
            o.set("phiH", m.Theta_hn);
            o.set("phiHx", m.Theta_hx);
            o.set("phiHy", m.Theta_hy);
            o.set("lamType", m.LamType);
            o.set("lamFill", m.LamFill);
            o.set("nStrands", m.NStrands);
            o.set("wireD", m.WireD);
            val bh = val::array();
            for (size_t k = 0; k < m.BHdata.size(); ++k) {
                val pt = val::object();
                pt.set("b", m.BHdata[k].re);
                pt.set("h", m.BHdata[k].im);
                bh.set(k, pt);
            }
            o.set("bhCurve", bh);
            mats.set(i, o);
        }
        docObj.set("materials", mats);

        val bdrys = val::array();
        for (size_t i = 0; i < doc.lineproplist.size(); ++i) {
            const auto& b = doc.lineproplist[i];
            val o = val::object();
            o.set("name", b.BdryName);
            o.set("format", b.BdryFormat);
            o.set("a0", b.A0);
            o.set("a1", b.A1);
            o.set("a2", b.A2);
            o.set("phi", b.phi);
            o.set("mu", b.Mu);
            o.set("sig", b.Sig);
            o.set("c0", ccomplexObj(b.c0));
            o.set("c1", ccomplexObj(b.c1));
            o.set("innerAngle", b.InnerAngle);
            o.set("outerAngle", b.OuterAngle);
            bdrys.set(i, o);
        }
        docObj.set("boundaries", bdrys);

        val pprops = val::array();
        for (size_t i = 0; i < doc.nodeproplist.size(); ++i) {
            const auto& p = doc.nodeproplist[i];
            val o = val::object();
            o.set("name", p.PointName);
            o.set("jp", ccomplexObj(p.Jp));
            o.set("ap", ccomplexObj(p.Ap));
            pprops.set(i, o);
        }
        docObj.set("pointProps", pprops);

        val circs = val::array();
        for (size_t i = 0; i < doc.circproplist.size(); ++i) {
            const auto& c = doc.circproplist[i];
            val o = val::object();
            o.set("name", c.CircName);
            o.set("amps", ccomplexObj(c.Amps));
            o.set("type", c.CircType);
            circs.set(i, o);
        }
        docObj.set("circuits", circs);
    } else if (physics == 1) {
        ElecDocument doc;
        if (!doc.OpenDocument(path)) {
            res.set("ok", false);
            res.set("error", "Failed to parse electrostatics (.fee) file");
            return res;
        }
        exportBaseDocument(doc, docObj);

        val mats = val::array();
        for (size_t i = 0; i < doc.blockproplist.size(); ++i) {
            const auto& m = doc.blockproplist[i];
            val o = val::object();
            o.set("name", m.BlockName);
            o.set("ex", m.ex);
            o.set("ey", m.ey);
            o.set("qv", m.qv);
            mats.set(i, o);
        }
        docObj.set("materials", mats);

        val bdrys = val::array();
        for (size_t i = 0; i < doc.lineproplist.size(); ++i) {
            const auto& b = doc.lineproplist[i];
            val o = val::object();
            o.set("name", b.BdryName);
            o.set("format", b.BdryFormat);
            o.set("v", b.V);
            o.set("qs", b.qs);
            o.set("c0", b.c0);
            o.set("c1", b.c1);
            bdrys.set(i, o);
        }
        docObj.set("boundaries", bdrys);

        val pprops = val::array();
        for (size_t i = 0; i < doc.nodeproplist.size(); ++i) {
            const auto& p = doc.nodeproplist[i];
            val o = val::object();
            o.set("name", p.PointName);
            o.set("v", p.V);
            o.set("qp", p.qp);
            pprops.set(i, o);
        }
        docObj.set("pointProps", pprops);

        val circs = val::array();
        for (size_t i = 0; i < doc.circproplist.size(); ++i) {
            const auto& c = doc.circproplist[i];
            val o = val::object();
            o.set("name", c.CircName);
            o.set("v", c.V);
            o.set("q", c.q);
            o.set("type", c.CircType);
            circs.set(i, o);
        }
        docObj.set("circuits", circs);
    } else if (physics == 2) {
        HeatDocument doc;
        if (!doc.OpenDocument(path)) {
            res.set("ok", false);
            res.set("error", "Failed to parse heat flow (.feh) file");
            return res;
        }
        exportBaseDocument(doc, docObj);
        docObj.set("dt", doc.dT);
        docObj.set("prevSoln", doc.PrevSoln);

        val mats = val::array();
        for (size_t i = 0; i < doc.blockproplist.size(); ++i) {
            const auto& m = doc.blockproplist[i];
            val o = val::object();
            o.set("name", m.BlockName);
            o.set("kx", m.Kx);
            o.set("ky", m.Ky);
            o.set("kt", m.Kt);
            o.set("qv", m.qv);
            val tk = val::array();
            for (int k = 0; k < m.npts; ++k) {
                val pt = val::object();
                pt.set("t", m.Kn[k].re);
                pt.set("k", m.Kn[k].im);
                tk.set(k, pt);
            }
            o.set("tkCurve", tk);
            mats.set(i, o);
        }
        docObj.set("materials", mats);

        val bdrys = val::array();
        for (size_t i = 0; i < doc.lineproplist.size(); ++i) {
            const auto& b = doc.lineproplist[i];
            val o = val::object();
            o.set("name", b.BdryName);
            o.set("format", b.BdryFormat);
            o.set("tset", b.Tset);
            o.set("qs", b.qs);
            o.set("tinf", b.Tinf);
            o.set("h", b.h);
            o.set("beta", b.beta);
            o.set("tinfRad", b.TinfRad);
            bdrys.set(i, o);
        }
        docObj.set("boundaries", bdrys);

        val pprops = val::array();
        for (size_t i = 0; i < doc.nodeproplist.size(); ++i) {
            const auto& p = doc.nodeproplist[i];
            val o = val::object();
            o.set("name", p.PointName);
            o.set("t", p.T);
            o.set("qp", p.qp);
            pprops.set(i, o);
        }
        docObj.set("pointProps", pprops);

        val circs = val::array();
        for (size_t i = 0; i < doc.circproplist.size(); ++i) {
            const auto& c = doc.circproplist[i];
            val o = val::object();
            o.set("name", c.CircName);
            o.set("t", c.T);
            o.set("q", c.q);
            o.set("type", c.CircType);
            circs.set(i, o);
        }
        docObj.set("circuits", circs);
    } else if (physics == 3) {
        CurrDocument doc;
        if (!doc.OpenDocument(path)) {
            res.set("ok", false);
            res.set("error", "Failed to parse current flow (.fec) file");
            return res;
        }
        exportBaseDocument(doc, docObj);
        docObj.set("frequency", doc.Frequency);

        val mats = val::array();
        for (size_t i = 0; i < doc.blockproplist.size(); ++i) {
            const auto& m = doc.blockproplist[i];
            val o = val::object();
            o.set("name", m.BlockName);
            o.set("ox", m.ox);
            o.set("oy", m.oy);
            o.set("ex", m.ex);
            o.set("ey", m.ey);
            o.set("ltx", m.ltx);
            o.set("lty", m.lty);
            mats.set(i, o);
        }
        docObj.set("materials", mats);

        val bdrys = val::array();
        for (size_t i = 0; i < doc.lineproplist.size(); ++i) {
            const auto& b = doc.lineproplist[i];
            val o = val::object();
            o.set("name", b.BdryName);
            o.set("format", b.BdryFormat);
            o.set("vs", ccomplexObj(b.vs));
            o.set("c0", ccomplexObj(b.c0));
            o.set("c1", ccomplexObj(b.c1));
            o.set("qs", ccomplexObj(b.qs));
            bdrys.set(i, o);
        }
        docObj.set("boundaries", bdrys);

        val pprops = val::array();
        for (size_t i = 0; i < doc.nodeproplist.size(); ++i) {
            const auto& p = doc.nodeproplist[i];
            val o = val::object();
            o.set("name", p.PointName);
            o.set("vp", ccomplexObj(p.vp));
            o.set("qp", ccomplexObj(p.qp));
            pprops.set(i, o);
        }
        docObj.set("pointProps", pprops);

        val circs = val::array();
        for (size_t i = 0; i < doc.circproplist.size(); ++i) {
            const auto& c = doc.circproplist[i];
            val o = val::object();
            o.set("name", c.CircName);
            o.set("vc", ccomplexObj(c.vc));
            o.set("qc", ccomplexObj(c.qc));
            o.set("type", c.CircType);
            circs.set(i, o);
        }
        docObj.set("circuits", circs);
    }

    res.set("ok", true);
    res.set("doc", docObj);
    return res;
}

// --- Serialize Document (JS object -> .fem / .fee / .feh / .fec text) ---

void populateMagDoc(const val& in, MagDocument& doc) {
    doc.NewDocument();
    importBaseDocument(in, doc);
    doc.Frequency = getDouble(in, "frequency", 0.0);
    doc.ACSolver = getInt(in, "acSolver", 0);
    doc.PrevSoln = getString(in, "prevSoln", "");
    doc.PrevType = getInt(in, "prevType", 0);

    val mats = in["materials"];
    if (!mats.isUndefined()) {
        int len = mats["length"].as<int>();
        for (int i = 0; i < len; ++i) {
            val m = mats[i];
            FMaterialProp mp;
            mp.BlockName = getString(m, "name", "Material");
            mp.mu_x = getDouble(m, "muX", 1.0);
            mp.mu_y = getDouble(m, "muY", 1.0);
            mp.H_c = getDouble(m, "hc", 0.0);
            mp.Jsrc = CComplex(getDouble(m, "jRe", 0.0), getDouble(m, "jIm", 0.0));
            mp.Cduct = getDouble(m, "sigma", 0.0);
            mp.Lam_d = getDouble(m, "lamD", 0.0);
            mp.Theta_hn = getDouble(m, "phiH", 0.0);
            mp.Theta_hx = getDouble(m, "phiHx", 0.0);
            mp.Theta_hy = getDouble(m, "phiHy", 0.0);
            mp.LamType = getInt(m, "lamType", 0);
            mp.LamFill = getDouble(m, "lamFill", 1.0);
            mp.NStrands = getInt(m, "nStrands", 0);
            mp.WireD = getDouble(m, "wireD", 0.0);
            val bh = m["bhCurve"];
            if (!bh.isUndefined()) {
                int blen = bh["length"].as<int>();
                mp.BHpoints = blen;
                mp.BHdata.reserve(blen);
                for (int k = 0; k < blen; ++k) {
                    mp.BHdata.push_back(CComplex(getDouble(bh[k], "b", 0.0), getDouble(bh[k], "h", 0.0)));
                }
            }
            doc.blockproplist.push_back(mp);
        }
    }

    val bdrys = in["boundaries"];
    if (!bdrys.isUndefined()) {
        int len = bdrys["length"].as<int>();
        for (int i = 0; i < len; ++i) {
            val b = bdrys[i];
            FBoundaryProp bp;
            bp.BdryName = getString(b, "name", "Boundary");
            bp.BdryFormat = getInt(b, "format", 0);
            bp.A0 = getDouble(b, "a0", 0.0);
            bp.A1 = getDouble(b, "a1", 0.0);
            bp.A2 = getDouble(b, "a2", 0.0);
            bp.phi = getDouble(b, "phi", 0.0);
            bp.Mu = getDouble(b, "mu", 0.0);
            bp.Sig = getDouble(b, "sig", 0.0);
            bp.c0 = readComplex(b["c0"]);
            bp.c1 = readComplex(b["c1"]);
            bp.InnerAngle = getDouble(b, "innerAngle", 0.0);
            bp.OuterAngle = getDouble(b, "outerAngle", 0.0);
            doc.lineproplist.push_back(bp);
        }
    }

    val pprops = in["pointProps"];
    if (!pprops.isUndefined()) {
        int len = pprops["length"].as<int>();
        for (int i = 0; i < len; ++i) {
            val p = pprops[i];
            FPointProp pp;
            pp.PointName = getString(p, "name", "Point");
            pp.Jp = readComplex(p["jp"]);
            pp.Ap = readComplex(p["ap"]);
            doc.nodeproplist.push_back(pp);
        }
    }

    val circs = in["circuits"];
    if (!circs.isUndefined()) {
        int len = circs["length"].as<int>();
        for (int i = 0; i < len; ++i) {
            val c = circs[i];
            FCircuit cp;
            cp.CircName = getString(c, "name", "Circuit");
            cp.Amps = readComplex(c["amps"]);
            cp.CircType = getInt(c, "type", 0);
            doc.circproplist.push_back(cp);
        }
    }
}

void populateElecDoc(const val& in, ElecDocument& doc) {
    doc.NewDocument();
    importBaseDocument(in, doc);

    val mats = in["materials"];
    if (!mats.isUndefined()) {
        int len = mats["length"].as<int>();
        for (int i = 0; i < len; ++i) {
            val m = mats[i];
            EMaterialProp mp;
            mp.BlockName = getString(m, "name", "Dielectric");
            mp.ex = getDouble(m, "ex", 1.0);
            mp.ey = getDouble(m, "ey", 1.0);
            mp.qv = getDouble(m, "qv", 0.0);
            doc.blockproplist.push_back(mp);
        }
    }

    val bdrys = in["boundaries"];
    if (!bdrys.isUndefined()) {
        int len = bdrys["length"].as<int>();
        for (int i = 0; i < len; ++i) {
            val b = bdrys[i];
            EBoundaryProp bp;
            bp.BdryName = getString(b, "name", "Boundary");
            bp.BdryFormat = getInt(b, "format", 0);
            bp.V = getDouble(b, "v", 0.0);
            bp.qs = getDouble(b, "qs", 0.0);
            bp.c0 = getDouble(b, "c0", 0.0);
            bp.c1 = getDouble(b, "c1", 0.0);
            doc.lineproplist.push_back(bp);
        }
    }

    val pprops = in["pointProps"];
    if (!pprops.isUndefined()) {
        int len = pprops["length"].as<int>();
        for (int i = 0; i < len; ++i) {
            val p = pprops[i];
            EPointProp pp;
            pp.PointName = getString(p, "name", "Point");
            pp.V = getDouble(p, "v", 0.0);
            pp.qp = getDouble(p, "qp", 0.0);
            doc.nodeproplist.push_back(pp);
        }
    }

    val circs = in["circuits"];
    if (!circs.isUndefined()) {
        int len = circs["length"].as<int>();
        for (int i = 0; i < len; ++i) {
            val c = circs[i];
            ECircuit cp;
            cp.CircName = getString(c, "name", "Conductor");
            cp.V = getDouble(c, "v", 0.0);
            cp.q = getDouble(c, "q", 0.0);
            cp.CircType = getInt(c, "type", 0);
            doc.circproplist.push_back(cp);
        }
    }
}

void populateHeatDoc(const val& in, HeatDocument& doc) {
    doc.NewDocument();
    importBaseDocument(in, doc);
    doc.dT = getDouble(in, "dt", 0.0);
    doc.PrevSoln = getString(in, "prevSoln", "");

    val mats = in["materials"];
    if (!mats.isUndefined()) {
        int len = mats["length"].as<int>();
        for (int i = 0; i < len; ++i) {
            val m = mats[i];
            HMaterialProp mp;
            mp.BlockName = getString(m, "name", "Material");
            mp.Kx = getDouble(m, "kx", 1.0);
            mp.Ky = getDouble(m, "ky", 1.0);
            mp.Kt = getDouble(m, "kt", 0.0);
            mp.qv = getDouble(m, "qv", 0.0);
            val tk = m["tkCurve"];
            if (!tk.isUndefined()) {
                int tlen = std::min(128, tk["length"].as<int>());
                mp.npts = tlen;
                for (int k = 0; k < tlen; ++k) {
                    mp.Kn[k] = CComplex(getDouble(tk[k], "t", 0.0), getDouble(tk[k], "k", 1.0));
                }
            }
            doc.blockproplist.push_back(mp);
        }
    }

    val bdrys = in["boundaries"];
    if (!bdrys.isUndefined()) {
        int len = bdrys["length"].as<int>();
        for (int i = 0; i < len; ++i) {
            val b = bdrys[i];
            HBoundaryProp bp;
            bp.BdryName = getString(b, "name", "Boundary");
            bp.BdryFormat = getInt(b, "format", 0);
            bp.Tset = getDouble(b, "tset", 0.0);
            bp.qs = getDouble(b, "qs", 0.0);
            bp.Tinf = getDouble(b, "tinf", 300.0);
            bp.h = getDouble(b, "h", 0.0);
            bp.beta = getDouble(b, "beta", 0.0);
            bp.TinfRad = getDouble(b, "tinfRad", 300.0);
            doc.lineproplist.push_back(bp);
        }
    }

    val pprops = in["pointProps"];
    if (!pprops.isUndefined()) {
        int len = pprops["length"].as<int>();
        for (int i = 0; i < len; ++i) {
            val p = pprops[i];
            HPointProp pp;
            pp.PointName = getString(p, "name", "Point");
            pp.T = getDouble(p, "t", 0.0);
            pp.qp = getDouble(p, "qp", 0.0);
            doc.nodeproplist.push_back(pp);
        }
    }

    val circs = in["circuits"];
    if (!circs.isUndefined()) {
        int len = circs["length"].as<int>();
        for (int i = 0; i < len; ++i) {
            val c = circs[i];
            HCircuit cp;
            cp.CircName = getString(c, "name", "Conductor");
            cp.T = getDouble(c, "t", 0.0);
            cp.q = getDouble(c, "q", 0.0);
            cp.CircType = getInt(c, "type", 0);
            doc.circproplist.push_back(cp);
        }
    }
}

void populateCurrDoc(const val& in, CurrDocument& doc) {
    doc.NewDocument();
    importBaseDocument(in, doc);
    doc.Frequency = getDouble(in, "frequency", 0.0);

    val mats = in["materials"];
    if (!mats.isUndefined()) {
        int len = mats["length"].as<int>();
        for (int i = 0; i < len; ++i) {
            val m = mats[i];
            CurrMaterialProp mp;
            mp.BlockName = getString(m, "name", "Conductor");
            mp.ox = getDouble(m, "ox", 0.0);
            mp.oy = getDouble(m, "oy", 0.0);
            mp.ex = getDouble(m, "ex", 1.0);
            mp.ey = getDouble(m, "ey", 1.0);
            mp.ltx = getDouble(m, "ltx", 0.0);
            mp.lty = getDouble(m, "lty", 0.0);
            doc.blockproplist.push_back(mp);
        }
    }

    val bdrys = in["boundaries"];
    if (!bdrys.isUndefined()) {
        int len = bdrys["length"].as<int>();
        for (int i = 0; i < len; ++i) {
            val b = bdrys[i];
            CurrBoundaryProp bp;
            bp.BdryName = getString(b, "name", "Boundary");
            bp.BdryFormat = getInt(b, "format", 0);
            bp.vs = readComplex(b["vs"]);
            bp.c0 = readComplex(b["c0"]);
            bp.c1 = readComplex(b["c1"]);
            bp.qs = readComplex(b["qs"]);
            doc.lineproplist.push_back(bp);
        }
    }

    val pprops = in["pointProps"];
    if (!pprops.isUndefined()) {
        int len = pprops["length"].as<int>();
        for (int i = 0; i < len; ++i) {
            val p = pprops[i];
            CurrPointProp pp;
            pp.PointName = getString(p, "name", "Point");
            pp.vp = readComplex(p["vp"]);
            pp.qp = readComplex(p["qp"]);
            doc.nodeproplist.push_back(pp);
        }
    }

    val circs = in["circuits"];
    if (!circs.isUndefined()) {
        int len = circs["length"].as<int>();
        for (int i = 0; i < len; ++i) {
            val c = circs[i];
            CurrCircuit cp;
            cp.CircName = getString(c, "name", "Conductor");
            cp.vc = readComplex(c["vc"]);
            cp.qc = readComplex(c["qc"]);
            cp.CircType = getInt(c, "type", 0);
            doc.circproplist.push_back(cp);
        }
    }
}

val serializeDocument(int physics, const val& docObj) {
    ensureWorkDir();
    std::string path = std::string(kWorkDir) + "/ser_out" + physicsExt(physics);
    val res = val::object();
    bool ok = false;
    if (physics == 0) {
        MagDocument doc;
        populateMagDoc(docObj, doc);
        ok = doc.SaveDocument(path);
    } else if (physics == 1) {
        ElecDocument doc;
        populateElecDoc(docObj, doc);
        ok = doc.SaveDocument(path);
    } else if (physics == 2) {
        HeatDocument doc;
        populateHeatDoc(docObj, doc);
        ok = doc.SaveDocument(path);
    } else if (physics == 3) {
        CurrDocument doc;
        populateCurrDoc(docObj, doc);
        ok = doc.SaveDocument(path);
    }
    res.set("ok", ok);
    if (ok) {
        res.set("text", readTextFile(path));
    } else {
        res.set("error", "Failed to serialize document");
    }
    return res;
}

val enforcePSLG(int physics, const std::string& fileText) {
    ensureWorkDir();
    std::string inPath = std::string(kWorkDir) + "/pslg_in" + physicsExt(physics);
    std::string outPath = std::string(kWorkDir) + "/pslg_out" + physicsExt(physics);
    val res = val::object();
    writeTextFile(inPath, fileText);
    bool ok = false;
    if (physics == 0) {
        MagDocument doc;
        if (doc.OpenDocument(inPath)) { doc.EnforcePSLG(); ok = doc.SaveDocument(outPath); }
    } else if (physics == 1) {
        ElecDocument doc;
        if (doc.OpenDocument(inPath)) { doc.EnforcePSLG(); ok = doc.SaveDocument(outPath); }
    } else if (physics == 2) {
        HeatDocument doc;
        if (doc.OpenDocument(inPath)) { doc.EnforcePSLG(); ok = doc.SaveDocument(outPath); }
    } else if (physics == 3) {
        CurrDocument doc;
        if (doc.OpenDocument(inPath)) { doc.EnforcePSLG(); ok = doc.SaveDocument(outPath); }
    }
    res.set("ok", ok);
    if (ok) res.set("text", readTextFile(outPath));
    else res.set("error", "Failed to enforce PSLG");
    return res;
}

val importDXF(int physics, const std::string& fileText, const std::string& dxfText, double tolerance) {
    ensureWorkDir();
    std::string docPath = std::string(kWorkDir) + "/dxf_doc" + physicsExt(physics);
    std::string dxfPath = std::string(kWorkDir) + "/import.dxf";
    std::string outPath = std::string(kWorkDir) + "/dxf_out" + physicsExt(physics);
    writeTextFile(docPath, fileText);
    writeTextFile(dxfPath, dxfText);

    val res = val::object();
    bool ok = false;
    if (physics == 0) {
        MagDocument doc;
        doc.OpenDocument(docPath);
        if (ReadDXF(doc, dxfPath, tolerance)) ok = doc.SaveDocument(outPath);
    } else if (physics == 1) {
        ElecDocument doc;
        doc.OpenDocument(docPath);
        if (ReadDXF(doc, dxfPath, tolerance)) ok = doc.SaveDocument(outPath);
    } else if (physics == 2) {
        HeatDocument doc;
        doc.OpenDocument(docPath);
        if (ReadDXF(doc, dxfPath, tolerance)) ok = doc.SaveDocument(outPath);
    } else if (physics == 3) {
        CurrDocument doc;
        doc.OpenDocument(docPath);
        if (ReadDXF(doc, dxfPath, tolerance)) ok = doc.SaveDocument(outPath);
    }
    res.set("ok", ok);
    if (ok) res.set("text", readTextFile(outPath));
    else res.set("error", "Failed to import DXF");
    return res;
}

val exportDXF(int physics, const std::string& fileText) {
    ensureWorkDir();
    std::string docPath = std::string(kWorkDir) + "/dxf_exp_in" + physicsExt(physics);
    std::string dxfPath = std::string(kWorkDir) + "/export.dxf";
    writeTextFile(docPath, fileText);

    val res = val::object();
    bool ok = false;
    if (physics == 0) {
        MagDocument doc;
        if (doc.OpenDocument(docPath)) ok = WriteDXF(doc, dxfPath);
    } else if (physics == 1) {
        ElecDocument doc;
        if (doc.OpenDocument(docPath)) ok = WriteDXF(doc, dxfPath);
    } else if (physics == 2) {
        HeatDocument doc;
        if (doc.OpenDocument(docPath)) ok = WriteDXF(doc, dxfPath);
    } else if (physics == 3) {
        CurrDocument doc;
        if (doc.OpenDocument(docPath)) ok = WriteDXF(doc, dxfPath);
    }
    res.set("ok", ok);
    if (ok) res.set("dxf", readTextFile(dxfPath));
    else res.set("error", "Failed to export DXF");
    return res;
}

val createOpenBoundary(int physics, const std::string& fileText, int nLayers, double radius, double cx, double cy, int bcType, bool useAuto) {
    ensureWorkDir();
    std::string inPath = std::string(kWorkDir) + "/abc_in" + physicsExt(physics);
    std::string outPath = std::string(kWorkDir) + "/abc_out" + physicsExt(physics);
    writeTextFile(inPath, fileText);

    MakeABCParams p;
    if (nLayers > 0) p.n = nLayers;
    if (!useAuto) {
        if (radius > 0) p.R = radius;
        p.x = cx;
        p.y = cy;
    }
    p.bctype = bcType;

    val res = val::object();
    try {
        bool ok = false;
        if (physics == 0) {
            MagDocument doc;
            if (doc.OpenDocument(inPath)) { mag_makeABC(doc, p); ok = doc.SaveDocument(outPath); }
        } else if (physics == 1) {
            ElecDocument doc;
            if (doc.OpenDocument(inPath)) { elec_makeABC(doc, p); ok = doc.SaveDocument(outPath); }
        } else if (physics == 2) {
            HeatDocument doc;
            if (doc.OpenDocument(inPath)) { heat_makeABC(doc, p); ok = doc.SaveDocument(outPath); }
        } else if (physics == 3) {
            CurrDocument doc;
            if (doc.OpenDocument(inPath)) { curr_makeABC(doc, p); ok = doc.SaveDocument(outPath); }
        }
        res.set("ok", ok);
        if (ok) res.set("text", readTextFile(outPath));
        else res.set("error", "Failed to create open boundary");
    } catch (const std::exception& e) {
        res.set("ok", false);
        res.set("error", std::string(e.what()));
    }
    return res;
}

// --- Tangle Mesh Preview ---

val meshPreview(int physics, const std::string& fileText) {
    ensureWorkDir();
    std::string path = std::string(kWorkDir) + "/preview" + physicsExt(physics);
    val res = val::object();
    if (!writeTextFile(path, fileText)) {
        res.set("ok", false);
        res.set("error", "Failed to write preview geometry");
        return res;
    }

    Mesh mesh;
    int rc = tangle_mesh_fem(path, mesh);
    if (rc != TANGLE_OK) {
        res.set("ok", false);
        res.set("code", rc);
        std::string msg = "Meshing failed";
        if (rc == TANGLE_ERR_NO_FILE) msg = "Input file not found";
        else if (rc == TANGLE_ERR_PARSE) msg = "Could not parse input file";
        else if (rc == TANGLE_ERR_MESH) msg = "Tangle mesher could not triangulate geometry (check for open/intersecting boundaries or missing block labels)";
        res.set("error", msg);
        return res;
    }

    std::vector<float> coords(mesh.vertices.size() * 2);
    for (size_t i = 0; i < mesh.vertices.size(); ++i) {
        coords[i * 2] = static_cast<float>(mesh.vertices[i].x);
        coords[i * 2 + 1] = static_cast<float>(mesh.vertices[i].y);
    }

    std::vector<int32_t> tris(mesh.triangles.size() * 3);
    std::vector<int32_t> regions(mesh.triangles.size());
    for (size_t i = 0; i < mesh.triangles.size(); ++i) {
        tris[i * 3] = mesh.triangles[i].v[0];
        tris[i * 3 + 1] = mesh.triangles[i].v[1];
        tris[i * 3 + 2] = mesh.triangles[i].v[2];
        regions[i] = static_cast<int32_t>(mesh.triangles[i].region_attrib) - 1;
    }

    res.set("ok", true);
    res.set("numNodes", static_cast<int>(mesh.vertices.size()));
    res.set("numElements", static_cast<int>(mesh.triangles.size()));
    res.set("coords", toFloat32ArrayDirect(coords));
    res.set("triangles", toInt32Array(tris));
    res.set("regions", toInt32Array(regions));
    return res;
}

// --- Post-Processor Solution Session (holds upstream ResultsDoc in WASM memory) ---

class SolutionSession {
public:
    int physics = -1;
    std::unique_ptr<ResultsDoc> mag;
    std::unique_ptr<ElecResultsDoc> elec;
    std::unique_ptr<HeatResultsDoc> heat;
    std::unique_ptr<CurrResultsDoc> curr;

    void clear() {
        mag.reset();
        elec.reset();
        heat.reset();
        curr.reset();
        physics = -1;
    }

    val load(int phys, const std::string& solutionText) {
        clear();
        ensureWorkDir();
        std::string path = std::string(kWorkDir) + "/solution" + resultsExt(phys);
        val res = val::object();
        if (!writeTextFile(path, solutionText)) {
            res.set("ok", false);
            res.set("error", "Failed to stage solution in MEMFS");
            return res;
        }

        if (phys == 0) {
            auto doc = std::make_unique<ResultsDoc>();
            if (!doc->OpenDocument(path)) {
                res.set("ok", false);
                res.set("error", "Failed to load .ans magnetics solution");
                return res;
            }
            physics = 0;
            mag = std::move(doc);
            return buildMagLoadResponse();
        } else if (phys == 1) {
            auto doc = std::make_unique<ElecResultsDoc>();
            if (!doc->OpenDocument(path)) {
                res.set("ok", false);
                res.set("error", "Failed to load .res electrostatics solution");
                return res;
            }
            physics = 1;
            elec = std::move(doc);
            return buildElecLoadResponse();
        } else if (phys == 2) {
            auto doc = std::make_unique<HeatResultsDoc>();
            if (!doc->OpenDocument(path)) {
                res.set("ok", false);
                res.set("error", "Failed to load .anh heat flow solution");
                return res;
            }
            physics = 2;
            heat = std::move(doc);
            return buildHeatLoadResponse();
        } else if (phys == 3) {
            auto doc = std::make_unique<CurrResultsDoc>();
            if (!doc->OpenDocument(path)) {
                res.set("ok", false);
                res.set("error", "Failed to load .anc current flow solution");
                return res;
            }
            physics = 3;
            curr = std::move(doc);
            return buildCurrLoadResponse();
        }

        res.set("ok", false);
        res.set("error", "Unknown physics type");
        return res;
    }

    val getFieldValues(const std::string& fieldKey, double phaseDeg) const {
        val out = val::object();
        double rad = phaseDeg * PI / 180.0;
        CComplex phaseFactor(std::cos(rad), std::sin(rad));

        if (physics == 0 && mag) {
            size_t nEl = mag->meshelem.size();
            std::vector<float> vals(nEl * 3);
            double minV = 1e300, maxV = -1e300;
            bool isAC = (mag->Frequency != 0.0);

            auto evalMag = [&](const RElement& el, int corner) -> double {
                CComplex b1 = el.b1[corner];
                CComplex b2 = el.b2[corner];
                CComplex h1 = el.h1[corner];
                CComplex h2 = el.h2[corner];
                CComplex J = el.J[corner];
                CComplex A = mag->meshnode[el.p[corner]].A;

                if (fieldKey == "Bmag") {
                    if (isAC) return std::sqrt(Re(b1 * conj(b1) + b2 * conj(b2)));
                    return std::hypot(b1.re, b2.re);
                } else if (fieldKey == "Bmag_inst") {
                    double bx = (b1 * phaseFactor).re;
                    double by = (b2 * phaseFactor).re;
                    return std::hypot(bx, by);
                } else if (fieldKey == "Bx") {
                    return (b1 * phaseFactor).re;
                } else if (fieldKey == "By") {
                    return (b2 * phaseFactor).re;
                } else if (fieldKey == "Hmag") {
                    if (isAC) return std::sqrt(Re(h1 * conj(h1) + h2 * conj(h2)));
                    return std::hypot(h1.re, h2.re);
                } else if (fieldKey == "Jmag") {
                    return (isAC ? abs(J) : J.re) * 1e-6; // MA/m^2
                } else if (fieldKey == "A") {
                    return isAC ? (A * phaseFactor).re : A.re;
                }
                return std::hypot(b1.re, b2.re);
            };

            for (size_t e = 0; e < nEl; ++e) {
                const auto& el = mag->meshelem[e];
                bool isExt = (el.lbl >= 0 && el.lbl < (int)mag->labellist.size() && mag->labellist[el.lbl].IsExternal);
                for (int c = 0; c < 3; ++c) {
                    double v = evalMag(el, c);
                    if (!std::isfinite(v)) v = 0.0;
                    vals[e * 3 + c] = static_cast<float>(v);
                    if (!isExt) {
                        if (v < minV) minV = v;
                        if (v > maxV) maxV = v;
                    }
                }
            }
            if (minV > maxV) { minV = 0.0; maxV = 1.0; }
            out.set("values", toFloat32ArrayDirect(vals));
            out.set("min", minV);
            out.set("max", maxV);
            out.set("unit", fieldKey == "Hmag" ? "A/m" : (fieldKey == "Jmag" ? "MA/m^2" : (fieldKey == "A" ? "Wb/m" : "T")));
            return out;
        }

        if (physics == 1 && elec) {
            size_t nEl = elec->meshelem.size();
            std::vector<float> vals(nEl * 3);
            double minV = 1e300, maxV = -1e300;
            for (size_t e = 0; e < nEl; ++e) {
                const auto& el = elec->meshelem[e];
                const auto& mat = elec->blockproplist[el.blk];
                bool isExt = (el.lbl >= 0 && el.lbl < (int)elec->labellist.size() && elec->labellist[el.lbl].IsExternal);
                for (int c = 0; c < 3; ++c) {
                    double v = 0.0;
                    CComplex D = el.d[c];
                    CComplex E(D.re / (mat.ex * eo), D.im / (mat.ey * eo));
                    if (fieldKey == "V") v = elec->meshnode[el.p[c]].V;
                    else if (fieldKey == "Emag") v = abs(E);
                    else if (fieldKey == "Dmag") v = abs(D);
                    else v = elec->meshnode[el.p[c]].V;
                    if (!std::isfinite(v)) v = 0.0;
                    vals[e * 3 + c] = static_cast<float>(v);
                    if (!isExt) {
                        if (v < minV) minV = v;
                        if (v > maxV) maxV = v;
                    }
                }
            }
            if (minV > maxV) { minV = 0.0; maxV = 1.0; }
            out.set("values", toFloat32ArrayDirect(vals));
            out.set("min", minV);
            out.set("max", maxV);
            out.set("unit", fieldKey == "Emag" ? "V/m" : (fieldKey == "Dmag" ? "C/m^2" : "V"));
            return out;
        }

        if (physics == 2 && heat) {
            size_t nEl = heat->meshelem.size();
            std::vector<float> vals(nEl * 3);
            double minV = 1e300, maxV = -1e300;
            for (size_t e = 0; e < nEl; ++e) {
                const auto& el = heat->meshelem[e];
                const auto& mat = heat->blockproplist[el.blk];
                bool isExt = (el.lbl >= 0 && el.lbl < (int)heat->labellist.size() && heat->labellist[el.lbl].IsExternal);
                for (int c = 0; c < 3; ++c) {
                    double T = heat->meshnode[el.p[c]].V;
                    CComplex F = el.d[c];
                    CComplex K = mat.GetK(T);
                    CComplex G(K.re > 0 ? F.re / K.re : 0.0, K.im > 0 ? F.im / K.im : 0.0);
                    double v = 0.0;
                    if (fieldKey == "T") v = T;
                    else if (fieldKey == "Fmag") v = abs(F);
                    else if (fieldKey == "Gmag") v = abs(G);
                    else v = T;
                    if (!std::isfinite(v)) v = 0.0;
                    vals[e * 3 + c] = static_cast<float>(v);
                    if (!isExt) {
                        if (v < minV) minV = v;
                        if (v > maxV) maxV = v;
                    }
                }
            }
            if (minV > maxV) { minV = 0.0; maxV = 1.0; }
            out.set("values", toFloat32ArrayDirect(vals));
            out.set("min", minV);
            out.set("max", maxV);
            out.set("unit", fieldKey == "Fmag" ? "W/m^2" : (fieldKey == "Gmag" ? "K/m" : "K"));
            return out;
        }

        if (physics == 3 && curr) {
            size_t nEl = curr->cmeshelem.size();
            std::vector<float> vals(nEl * 3);
            double minV = 1e300, maxV = -1e300;
            for (size_t e = 0; e < nEl; ++e) {
                const auto& el = curr->cmeshelem[e];
                const auto& mat = curr->blockproplist[el.blk];
                bool isExt = (el.lbl >= 0 && el.lbl < (int)curr->labellist.size() && curr->labellist[el.lbl].IsExternal);
                for (int c = 0; c < 3; ++c) {
                    CComplex V = curr->cmeshnode[el.p[c]].V;
                    CComplex Jx = el.jx[c];
                    CComplex Jy = el.jy[c];
                    CComplex Ex = (abs(mat.Kx) > 0) ? (Jx / mat.Kx) : CComplex(0, 0);
                    CComplex Ey = (abs(mat.Ky) > 0) ? (Jy / mat.Ky) : CComplex(0, 0);
                    double v = 0.0;
                    if (fieldKey == "Vmag") v = abs(V);
                    else if (fieldKey == "Vre") v = (V * phaseFactor).re;
                    else if (fieldKey == "Jmag") v = std::sqrt(Re(Jx * conj(Jx) + Jy * conj(Jy)));
                    else if (fieldKey == "Emag") v = std::sqrt(Re(Ex * conj(Ex) + Ey * conj(Ey)));
                    else v = abs(V);
                    if (!std::isfinite(v)) v = 0.0;
                    vals[e * 3 + c] = static_cast<float>(v);
                    if (!isExt) {
                        if (v < minV) minV = v;
                        if (v > maxV) maxV = v;
                    }
                }
            }
            if (minV > maxV) { minV = 0.0; maxV = 1.0; }
            out.set("values", toFloat32ArrayDirect(vals));
            out.set("min", minV);
            out.set("max", maxV);
            out.set("unit", fieldKey == "Jmag" ? "A/m^2" : (fieldKey == "Emag" ? "V/m" : "V"));
            return out;
        }

        out.set("values", val::global("Float32Array").new_(0));
        out.set("min", 0.0);
        out.set("max", 1.0);
        out.set("unit", "");
        return out;
    }

    val getVectorField(int maxArrows, double phaseDeg) const {
        val out = val::object();
        double rad = phaseDeg * PI / 180.0;
        CComplex pf(std::cos(rad), std::sin(rad));

        std::vector<float> xs, ys, vxs, vys;
        double maxMag = 0.0;

        if (physics == 0 && mag) {
            size_t n = mag->meshelem.size();
            size_t step = std::max<size_t>(1, n / std::max(1, maxArrows));
            for (size_t i = 0; i < n; i += step) {
                const auto& el = mag->meshelem[i];
                if (el.lbl >= 0 && el.lbl < (int)mag->labellist.size() && mag->labellist[el.lbl].IsExternal) continue;
                double bx = (el.B1 * pf).re;
                double by = (el.B2 * pf).re;
                double m = std::hypot(bx, by);
                if (m > maxMag) maxMag = m;
                xs.push_back(static_cast<float>(el.ctr.re));
                ys.push_back(static_cast<float>(el.ctr.im));
                vxs.push_back(static_cast<float>(bx));
                vys.push_back(static_cast<float>(by));
            }
        } else if (physics == 1 && elec) {
            size_t n = elec->meshelem.size();
            size_t step = std::max<size_t>(1, n / std::max(1, maxArrows));
            for (size_t i = 0; i < n; i += step) {
                const auto& el = elec->meshelem[i];
                const auto& mat = elec->blockproplist[el.blk];
                double ex = el.D.re / (mat.ex * eo);
                double ey = el.D.im / (mat.ey * eo);
                double m = std::hypot(ex, ey);
                if (m > maxMag) maxMag = m;
                xs.push_back(static_cast<float>(el.ctr.re));
                ys.push_back(static_cast<float>(el.ctr.im));
                vxs.push_back(static_cast<float>(ex));
                vys.push_back(static_cast<float>(ey));
            }
        } else if (physics == 2 && heat) {
            size_t n = heat->meshelem.size();
            size_t step = std::max<size_t>(1, n / std::max(1, maxArrows));
            for (size_t i = 0; i < n; i += step) {
                const auto& el = heat->meshelem[i];
                double fx = el.D.re;
                double fy = el.D.im;
                double m = std::hypot(fx, fy);
                if (m > maxMag) maxMag = m;
                xs.push_back(static_cast<float>(el.ctr.re));
                ys.push_back(static_cast<float>(el.ctr.im));
                vxs.push_back(static_cast<float>(fx));
                vys.push_back(static_cast<float>(fy));
            }
        } else if (physics == 3 && curr) {
            size_t n = curr->cmeshelem.size();
            size_t step = std::max<size_t>(1, n / std::max(1, maxArrows));
            for (size_t i = 0; i < n; i += step) {
                const auto& el = curr->cmeshelem[i];
                double jx = (el.Jx * pf).re;
                double jy = (el.Jy * pf).re;
                double m = std::hypot(jx, jy);
                if (m > maxMag) maxMag = m;
                xs.push_back(static_cast<float>(el.ctr.re));
                ys.push_back(static_cast<float>(el.ctr.im));
                vxs.push_back(static_cast<float>(jx));
                vys.push_back(static_cast<float>(jy));
            }
        }

        out.set("xs", toFloat32ArrayDirect(xs));
        out.set("ys", toFloat32ArrayDirect(ys));
        out.set("vxs", toFloat32ArrayDirect(vxs));
        out.set("vys", toFloat32ArrayDirect(vys));
        out.set("maxMag", maxMag);
        return out;
    }

    val getPointValues(double x, double y) {
        val out = val::object();
        if (physics == 0 && mag) {
            ResultsDoc::PointVals u;
            if (!mag->GetPointValues(x, y, u)) {
                out.set("inside", false);
                return out;
            }
            out.set("inside", true);
            out.set("A", ccomplexObj(u.A));
            out.set("Bx", ccomplexObj(u.B1));
            out.set("By", ccomplexObj(u.B2));
            out.set("Bmag", std::sqrt(Re(u.B1 * conj(u.B1) + u.B2 * conj(u.B2))));
            out.set("Hx", ccomplexObj(u.H1));
            out.set("Hy", ccomplexObj(u.H2));
            out.set("Hmag", std::sqrt(Re(u.H1 * conj(u.H1) + u.H2 * conj(u.H2))));
            out.set("muX", ccomplexObj(u.mu1));
            out.set("muY", ccomplexObj(u.mu2));
            out.set("Je", ccomplexObj(u.Je));
            out.set("Js", ccomplexObj(u.Js));
            out.set("energy", u.E);
            out.set("Ph", u.Ph);
            out.set("Pe", u.Pe);
            return out;
        }
        if (physics == 1 && elec) {
            EPointVals u;
            if (!elec->GetPointValues(x, y, u)) {
                out.set("inside", false);
                return out;
            }
            out.set("inside", true);
            out.set("V", u.V);
            out.set("Ex", u.E.re);
            out.set("Ey", u.E.im);
            out.set("Emag", abs(u.E));
            out.set("Dx", u.D.re);
            out.set("Dy", u.D.im);
            out.set("Dmag", abs(u.D));
            out.set("ex", u.e.re);
            out.set("ey", u.e.im);
            out.set("energy", u.nrg);
            return out;
        }
        if (physics == 2 && heat) {
            HPointVals u;
            if (!heat->GetPointValues(x, y, u)) {
                out.set("inside", false);
                return out;
            }
            out.set("inside", true);
            out.set("T", u.T);
            out.set("Fx", u.F.re);
            out.set("Fy", u.F.im);
            out.set("Fmag", abs(u.F));
            out.set("Gx", u.G.re);
            out.set("Gy", u.G.im);
            out.set("Gmag", abs(u.G));
            out.set("Kx", u.K.re);
            out.set("Ky", u.K.im);
            return out;
        }
        if (physics == 3 && curr) {
            CPointVals u;
            if (!curr->GetPointValues(x, y, u)) {
                out.set("inside", false);
                return out;
            }
            out.set("inside", true);
            out.set("V", ccomplexObj(u.V));
            out.set("Vmag", abs(u.V));
            out.set("Jx", ccomplexObj(u.Jx));
            out.set("Jy", ccomplexObj(u.Jy));
            out.set("Jmag", std::sqrt(Re(u.Jx * conj(u.Jx) + u.Jy * conj(u.Jy))));
            out.set("Ex", ccomplexObj(u.Ex));
            out.set("Ey", ccomplexObj(u.Ey));
            out.set("Emag", std::sqrt(Re(u.Ex * conj(u.Ex) + u.Ey * conj(u.Ey))));
            out.set("ox", u.ox);
            out.set("oy", u.oy);
            return out;
        }
        out.set("inside", false);
        return out;
    }

    val computeBlockIntegrals(const val& selectedLabelIndices) {
        val out = val::object();
        std::vector<int> indices;
        int len = selectedLabelIndices["length"].as<int>();
        for (int i = 0; i < len; ++i) indices.push_back(selectedLabelIndices[i].as<int>());

        if (physics == 0 && mag) {
            for (auto& l : mag->labellist) l.IsSelected = false;
            for (int idx : indices) {
                if (idx >= 0 && idx < (int)mag->labellist.size()) mag->labellist[idx].IsSelected = true;
            }
            mag->bHasMask = false;
            out.set("area", mag->BlockIntegral(5).re);
            out.set("volume", mag->BlockIntegral(10).re);
            out.set("energy", mag->BlockIntegral(2).re);
            out.set("coenergy", mag->BlockIntegral(17).re);
            out.set("hysteresisLoss", mag->BlockIntegral(3).re);
            out.set("resistiveLoss", mag->BlockIntegral(4).re);
            out.set("totalLoss", mag->BlockIntegral(6).re);
            out.set("totalCurrent", ccomplexObj(mag->BlockIntegral(7)));
            out.set("lorentzFx", mag->BlockIntegral(11).re);
            out.set("lorentzFy", mag->BlockIntegral(12).re);
            out.set("lorentzTorque", mag->BlockIntegral(15).re);
            double wstFx = mag->BlockIntegral(18).re;
            bool maskInvalid = mag->maskSelectionInvalid;
            double wstFy = maskInvalid ? 0.0 : mag->BlockIntegral(19).re;
            double wstTorque = maskInvalid ? 0.0 : mag->BlockIntegral(22).re;
            out.set("wstFx", wstFx);
            out.set("wstFy", wstFy);
            out.set("wstTorque", wstTorque);
            out.set("maskInvalid", maskInvalid);
            return out;
        }

        if (physics == 1 && elec) {
            for (auto& l : elec->labellist) l.IsSelected = false;
            for (int idx : indices) {
                if (idx >= 0 && idx < (int)elec->labellist.size()) elec->labellist[idx].IsSelected = true;
            }
            elec->bHasMask = false;
            out.set("energy", elec->BlockIntegral(0).re);
            out.set("area", elec->BlockIntegral(1).re);
            out.set("volume", elec->BlockIntegral(2).re);
            out.set("avgD", ccomplexObj(elec->BlockIntegral(3)));
            out.set("avgE", ccomplexObj(elec->BlockIntegral(4)));
            CComplex f = elec->BlockIntegral(5);
            bool maskInvalid = elec->maskSelectionInvalid;
            double tq = maskInvalid ? 0.0 : elec->BlockIntegral(6).re;
            out.set("wstFx", f.re);
            out.set("wstFy", f.im);
            out.set("wstTorque", tq);
            out.set("maskInvalid", maskInvalid);
            return out;
        }

        if (physics == 2 && heat) {
            for (auto& l : heat->labellist) l.IsSelected = false;
            for (int idx : indices) {
                if (idx >= 0 && idx < (int)heat->labellist.size()) heat->labellist[idx].IsSelected = true;
            }
            out.set("avgTemperature", heat->BlockIntegral(0).re);
            out.set("area", heat->BlockIntegral(1).re);
            out.set("volume", heat->BlockIntegral(2).re);
            out.set("avgFlux", ccomplexObj(heat->BlockIntegral(3)));
            out.set("avgGradient", ccomplexObj(heat->BlockIntegral(4)));
            return out;
        }

        if (physics == 3 && curr) {
            for (auto& l : curr->labellist) l.IsSelected = false;
            for (int idx : indices) {
                if (idx >= 0 && idx < (int)curr->labellist.size()) curr->labellist[idx].IsSelected = true;
            }
            out.set("realPower", curr->BlockIntegral(0).re);
            out.set("reactivePower", curr->BlockIntegral(1).re);
            out.set("apparentPower", abs(curr->BlockIntegral(2)));
            out.set("storedEnergy", curr->BlockIntegral(3).re);
            out.set("area", curr->BlockIntegral(4).re);
            out.set("volume", curr->BlockIntegral(5).re);
            return out;
        }
        return out;
    }

    val computeGapIntegrals() const {
        val arr = val::array();
        if (physics != 0 || !mag) return arr;
        for (size_t idx = 0; idx < mag->agelist.size(); ++idx) {
            const auto& age = mag->agelist[idx];
            double R = (age.ri + age.ro) / 2.0;
            double tq = 0.0;
            for (int k = 0; k < age.nn; ++k) {
                tq += (age.brc[k].re * age.btc[k].re + age.brc[k].im * age.btc[k].im +
                       age.brs[k].re * age.bts[k].re + age.brs[k].im * age.bts[k].im);
            }
            tq *= PI * R * R * mag->Depth / muo;
            if (mag->Frequency != 0.0) tq /= 2.0;

            double Ri = age.ri / R, Ro = age.ro / R;
            double dr = R * (Ro - Ri);
            double W = 0.0;
            for (int k = 0; k < age.nn; ++k) {
                int n = age.nh[k];
                if (n != 0) {
                    W += Re(age.brs[k] * conj(age.brs[k]) + age.brc[k] * conj(age.brc[k]) +
                            age.bts[k] * conj(age.bts[k]) + age.btc[k] * conj(age.btc[k])) * dr;
                } else {
                    W += 2.0 * dr * Re(age.btc[k] * conj(age.btc[k]));
                }
            }
            W *= PI * R * mag->Depth / (2.0 * muo);
            if (mag->Frequency != 0.0) W *= 0.5;

            CComplex fx(0, 0), fy(0, 0);
            if (std::round(age.totalArcLength) == 360.0) {
                for (int k = 1; k < age.nn; ++k) {
                    CComplex dfx = (age.brs[k] + age.btc[k]) * conj(age.brs[k - 1] - age.btc[k - 1]) +
                                   (age.brs[k - 1] - age.btc[k - 1]) * conj(age.brs[k] + age.btc[k]) +
                                   (age.brc[k] - age.bts[k]) * conj(age.brc[k - 1] + age.bts[k - 1]) +
                                   (age.brc[k - 1] + age.bts[k - 1]) * conj(age.brc[k] - age.bts[k]);
                    CComplex dfy = ((-age.brc[k] + age.bts[k]) * conj(age.brs[k - 1] - age.btc[k - 1]) +
                                    (age.brc[k - 1] + age.bts[k - 1]) * conj(age.brs[k] + age.btc[k]) +
                                    (age.brs[k] + age.btc[k]) * conj(age.brc[k - 1] + age.bts[k - 1]) +
                                    (-age.brs[k - 1] + age.btc[k - 1]) * conj(age.brc[k] - age.bts[k]));
                    fx = fx + CComplex(dfx.re, 0);
                    fy = fy + CComplex(dfy.re, 0);
                }
                fx = fx * mag->Depth * PI * R / (4.0 * muo);
                fy = fy * mag->Depth * PI * R / (4.0 * muo);
                if (mag->Frequency != 0.0) { fx = fx * 0.5; fy = fy * 0.5; }
            }

            val o = val::object();
            o.set("name", age.BdryName);
            o.set("torque", tq);
            o.set("energy", W);
            o.set("fx", fx.re);
            o.set("fy", fy.re);
            o.set("ri", age.ri);
            o.set("ro", age.ro);
            o.set("innerAngle", age.InnerAngle);
            o.set("outerAngle", age.OuterAngle);
            o.set("totalArcLength", age.totalArcLength);
            arr.set(idx, o);
        }
        return arr;
    }

    val computeLinePlot(const val& pointsArr, int plotType, int numSamples) {
        val out = val::object();
        int len = pointsArr["length"].as<int>();
        std::vector<CComplex> pts;
        pts.reserve(len);
        for (int i = 0; i < len; ++i) {
            pts.push_back(CComplex(getDouble(pointsArr[i], "x", 0.0), getDouble(pointsArr[i], "y", 0.0)));
        }
        if (pts.size() < 2) {
            out.set("ok", false);
            return out;
        }

        int samples = std::max(2, numSamples);
        std::vector<double> dists;
        std::vector<double> values;
        bool handled = false;

        if (physics == 0 && mag) {
            handled = true;
            mag->contour = pts;
            std::vector<ResultsDoc::XYPlotPoint> xy;
            mag->GetLineValues(xy, plotType, samples);
            dists.reserve(xy.size());
            values.reserve(xy.size());
            for (const auto& p : xy) {
                dists.push_back(p.x);
                values.push_back(p.vals.empty() ? 0.0 : p.vals[0]);
            }
            // Upstream ResultsDoc::LineIntegral writes up to 4 entries (z[0..3]).
            CComplex z0[4] = {}, z1[4] = {}, z3[4] = {}, z4[4] = {};
            mag->LineIntegral(0, z0); // B.n
            mag->LineIntegral(1, z1); // H.t
            mag->LineIntegral(3, z3); // Force from stress tensor
            mag->LineIntegral(4, z4); // Torque from stress tensor
            val ints = val::object();
            ints.set("fluxNormal", z0[0].re);
            ints.set("avgBnormal", z0[1].re);
            ints.set("htIntegral", z1[0].re);
            ints.set("stressFx", z3[0].re);
            ints.set("stressFy", z3[1].re);
            ints.set("stressTorque", z4[0].re);
            out.set("integrals", ints);
        } else if (physics == 1 && elec) {
            handled = true;
            elec->contour = pts;
            std::vector<ElecResultsDoc::XYPlotPoint> xy;
            elec->GetLineValues(xy, plotType, samples);
            dists.reserve(xy.size());
            values.reserve(xy.size());
            for (const auto& p : xy) {
                dists.push_back(p.x);
                values.push_back(p.vals.empty() ? 0.0 : p.vals[0]);
            }
            // Upstream ElecResultsDoc::LineIntegral writes up to 4 entries (z[0..3]).
            double z0[4] = {}, z1[4] = {}, z3[4] = {}, z4[4] = {};
            elec->LineIntegral(0, z0); // E.t
            elec->LineIntegral(1, z1); // D.n
            elec->LineIntegral(3, z3); // Force
            elec->LineIntegral(4, z4); // Torque
            val ints = val::object();
            ints.set("etIntegral", z0[0]);
            ints.set("dnIntegral", z1[0]);
            ints.set("stressFx", z3[0]);
            ints.set("stressFy", z3[1]);
            ints.set("stressTorque", z4[0]);
            out.set("integrals", ints);
        } else if (physics == 2 && heat) {
            handled = true;
            heat->contour = pts;
            std::vector<HeatResultsDoc::XYPlotPoint> xy;
            heat->GetLineValues(xy, plotType, samples);
            dists.reserve(xy.size());
            values.reserve(xy.size());
            for (const auto& p : xy) {
                dists.push_back(p.x);
                values.push_back(p.vals.empty() ? 0.0 : p.vals[0]);
            }
            // Upstream HeatResultsDoc::LineIntegral: 0=G.t, 1=F.n, 3=Avg Temp.
            double z0[4] = {}, z1[4] = {}, z3[4] = {};
            heat->LineIntegral(0, z0); // G.t
            heat->LineIntegral(1, z1); // F.n
            heat->LineIntegral(3, z3); // Average temperature
            val ints = val::object();
            ints.set("gtIntegral", z0[0]);
            ints.set("fnIntegral", z1[0]);
            ints.set("avgTemp", z3[0]);
            out.set("integrals", ints);
        } else if (physics == 3 && curr) {
            handled = true;
            curr->contour = pts;
            std::vector<CurrResultsDoc::XYPlotPoint> xy;
            curr->GetLineValues(xy, plotType, samples);
            dists.reserve(xy.size());
            values.reserve(xy.size());
            for (const auto& p : xy) {
                dists.push_back(p.x);
                values.push_back(p.vals.empty() ? 0.0 : p.vals[0]);
            }
            // Upstream CurrResultsDoc::LineIntegral writes up to 4 entries (z[0..3]).
            CComplex z0[4] = {}, z1[4] = {};
            curr->LineIntegral(0, z0);
            curr->LineIntegral(1, z1);
            val ints = val::object();
            ints.set("etIntegral", z0[0].re);
            ints.set("jnIntegral", z1[0].re);
            out.set("integrals", ints);
        }

        if (!handled) {
            out.set("ok", false);
            return out;
        }

        out.set("ok", true);
        out.set("dists", toFloat64Array(dists));
        out.set("values", toFloat64Array(values));
        return out;
    }

    val computeGapPlot(int ageIdx, int plotType, int numSamples) {
        val out = val::object();
        if (physics != 0 || !mag || ageIdx < 0 || ageIdx >= (int)mag->agelist.size()) {
            out.set("ok", false);
            return out;
        }
        std::vector<ResultsDoc::XYPlotPoint> xy;
        mag->GetGapValues(xy, plotType, numSamples, ageIdx);
        std::vector<double> angles, values;
        angles.reserve(xy.size());
        values.reserve(xy.size());
        for (const auto& p : xy) {
            angles.push_back(p.x);
            values.push_back(p.vals.empty() ? 0.0 : p.vals[0]);
        }
        out.set("ok", true);
        out.set("angles", toFloat64Array(angles));
        out.set("values", toFloat64Array(values));
        return out;
    }

private:
    val buildMagLoadResponse() {
        val res = val::object();
        res.set("ok", true);
        res.set("physics", 0);
        res.set("numNodes", static_cast<int>(mag->meshnode.size()));
        res.set("numElements", static_cast<int>(mag->meshelem.size()));
        res.set("problemType", mag->ProblemType);
        res.set("lengthUnits", mag->LengthUnits);
        res.set("depth", mag->Depth);
        res.set("frequency", mag->Frequency);

        std::vector<float> coords(mag->meshnode.size() * 2);
        std::vector<float> potential(mag->meshnode.size());
        for (size_t i = 0; i < mag->meshnode.size(); ++i) {
            coords[i * 2] = static_cast<float>(mag->meshnode[i].x);
            coords[i * 2 + 1] = static_cast<float>(mag->meshnode[i].y);
            potential[i] = static_cast<float>(mag->meshnode[i].A.re);
        }
        std::vector<int32_t> tris(mag->meshelem.size() * 3);
        std::vector<int32_t> lbls(mag->meshelem.size());
        for (size_t i = 0; i < mag->meshelem.size(); ++i) {
            tris[i * 3] = mag->meshelem[i].p[0];
            tris[i * 3 + 1] = mag->meshelem[i].p[1];
            tris[i * 3 + 2] = mag->meshelem[i].p[2];
            lbls[i] = mag->meshelem[i].lbl;
        }
        res.set("coords", toFloat32ArrayDirect(coords));
        res.set("triangles", toInt32Array(tris));
        res.set("elementLabels", toInt32Array(lbls));
        res.set("potential", toFloat32ArrayDirect(potential));
        res.set("potentialMin", mag->A_lb);
        res.set("potentialMax", mag->A_ub);

        val circs = val::array();
        for (size_t i = 0; i < mag->circproplist.size(); ++i) {
            val c = val::object();
            c.set("name", mag->circproplist[i].CircName);
            c.set("amps", ccomplexObj(mag->circproplist[i].Amps));
            c.set("voltage", ccomplexObj(mag->GetVoltageDrop(static_cast<int>(i))));
            c.set("fluxLinkage", ccomplexObj(mag->GetFluxLinkage(static_cast<int>(i))));
            c.set("type", mag->circproplist[i].CircType);
            circs.set(i, c);
        }
        res.set("circuits", circs);
        res.set("airGaps", computeGapIntegrals());

        val labelMeta = val::array();
        for (size_t i = 0; i < mag->labellist.size(); ++i) {
            val l = val::object();
            l.set("index", static_cast<int>(i));
            l.set("x", mag->labellist[i].x);
            l.set("y", mag->labellist[i].y);
            l.set("inGroup", mag->labellist[i].InGroup);
            int bt = mag->labellist[i].BlockType;
            l.set("material", (bt >= 0 && bt < (int)mag->blockproplist.size()) ? mag->blockproplist[bt].BlockName : "<None>");
            labelMeta.set(i, l);
        }
        res.set("labels", labelMeta);
        return res;
    }

    val buildElecLoadResponse() {
        val res = val::object();
        res.set("ok", true);
        res.set("physics", 1);
        res.set("numNodes", static_cast<int>(elec->meshnode.size()));
        res.set("numElements", static_cast<int>(elec->meshelem.size()));
        res.set("problemType", elec->ProblemType);
        res.set("lengthUnits", elec->LengthUnits);
        res.set("depth", elec->Depth);
        res.set("frequency", 0.0);

        std::vector<float> coords(elec->meshnode.size() * 2);
        std::vector<float> potential(elec->meshnode.size());
        for (size_t i = 0; i < elec->meshnode.size(); ++i) {
            coords[i * 2] = static_cast<float>(elec->meshnode[i].x);
            coords[i * 2 + 1] = static_cast<float>(elec->meshnode[i].y);
            potential[i] = static_cast<float>(elec->meshnode[i].V);
        }
        std::vector<int32_t> tris(elec->meshelem.size() * 3);
        std::vector<int32_t> lbls(elec->meshelem.size());
        for (size_t i = 0; i < elec->meshelem.size(); ++i) {
            tris[i * 3] = elec->meshelem[i].p[0];
            tris[i * 3 + 1] = elec->meshelem[i].p[1];
            tris[i * 3 + 2] = elec->meshelem[i].p[2];
            lbls[i] = elec->meshelem[i].lbl;
        }
        res.set("coords", toFloat32ArrayDirect(coords));
        res.set("triangles", toInt32Array(tris));
        res.set("elementLabels", toInt32Array(lbls));
        res.set("potential", toFloat32ArrayDirect(potential));
        res.set("potentialMin", elec->A_lb);
        res.set("potentialMax", elec->A_ub);

        val circs = val::array();
        for (size_t i = 0; i < elec->circproplist.size(); ++i) {
            val c = val::object();
            c.set("name", elec->circproplist[i].CircName);
            c.set("voltage", elec->circproplist[i].V);
            c.set("charge", elec->circproplist[i].q);
            c.set("type", elec->circproplist[i].CircType);
            circs.set(i, c);
        }
        res.set("circuits", circs);
        res.set("airGaps", val::array());

        val labelMeta = val::array();
        for (size_t i = 0; i < elec->labellist.size(); ++i) {
            val l = val::object();
            l.set("index", static_cast<int>(i));
            l.set("x", elec->labellist[i].x);
            l.set("y", elec->labellist[i].y);
            l.set("inGroup", elec->labellist[i].InGroup);
            int bt = elec->labellist[i].BlockType;
            l.set("material", (bt >= 0 && bt < (int)elec->blockproplist.size()) ? elec->blockproplist[bt].BlockName : "<None>");
            labelMeta.set(i, l);
        }
        res.set("labels", labelMeta);
        return res;
    }

    val buildHeatLoadResponse() {
        val res = val::object();
        res.set("ok", true);
        res.set("physics", 2);
        res.set("numNodes", static_cast<int>(heat->meshnode.size()));
        res.set("numElements", static_cast<int>(heat->meshelem.size()));
        res.set("problemType", heat->ProblemType);
        res.set("lengthUnits", heat->LengthUnits);
        res.set("depth", heat->Depth);
        res.set("frequency", 0.0);

        std::vector<float> coords(heat->meshnode.size() * 2);
        std::vector<float> potential(heat->meshnode.size());
        for (size_t i = 0; i < heat->meshnode.size(); ++i) {
            coords[i * 2] = static_cast<float>(heat->meshnode[i].x);
            coords[i * 2 + 1] = static_cast<float>(heat->meshnode[i].y);
            potential[i] = static_cast<float>(heat->meshnode[i].V);
        }
        std::vector<int32_t> tris(heat->meshelem.size() * 3);
        std::vector<int32_t> lbls(heat->meshelem.size());
        for (size_t i = 0; i < heat->meshelem.size(); ++i) {
            tris[i * 3] = heat->meshelem[i].p[0];
            tris[i * 3 + 1] = heat->meshelem[i].p[1];
            tris[i * 3 + 2] = heat->meshelem[i].p[2];
            lbls[i] = heat->meshelem[i].lbl;
        }
        res.set("coords", toFloat32ArrayDirect(coords));
        res.set("triangles", toInt32Array(tris));
        res.set("elementLabels", toInt32Array(lbls));
        res.set("potential", toFloat32ArrayDirect(potential));
        res.set("potentialMin", heat->A_lb);
        res.set("potentialMax", heat->A_ub);

        val circs = val::array();
        for (size_t i = 0; i < heat->circproplist.size(); ++i) {
            val c = val::object();
            c.set("name", heat->circproplist[i].CircName);
            c.set("temperature", heat->circproplist[i].V);
            c.set("heatFlux", heat->circproplist[i].q);
            c.set("type", heat->circproplist[i].CircType);
            circs.set(i, c);
        }
        res.set("circuits", circs);
        res.set("airGaps", val::array());

        val labelMeta = val::array();
        for (size_t i = 0; i < heat->labellist.size(); ++i) {
            val l = val::object();
            l.set("index", static_cast<int>(i));
            l.set("x", heat->labellist[i].x);
            l.set("y", heat->labellist[i].y);
            l.set("inGroup", heat->labellist[i].InGroup);
            int bt = heat->labellist[i].BlockType;
            l.set("material", (bt >= 0 && bt < (int)heat->blockproplist.size()) ? heat->blockproplist[bt].BlockName : "<None>");
            labelMeta.set(i, l);
        }
        res.set("labels", labelMeta);
        return res;
    }

    val buildCurrLoadResponse() {
        val res = val::object();
        res.set("ok", true);
        res.set("physics", 3);
        res.set("numNodes", static_cast<int>(curr->cmeshnode.size()));
        res.set("numElements", static_cast<int>(curr->cmeshelem.size()));
        res.set("problemType", curr->ProblemType);
        res.set("lengthUnits", curr->LengthUnits);
        res.set("depth", curr->Depth);
        res.set("frequency", curr->Frequency);

        std::vector<float> coords(curr->cmeshnode.size() * 2);
        std::vector<float> potential(curr->cmeshnode.size());
        for (size_t i = 0; i < curr->cmeshnode.size(); ++i) {
            coords[i * 2] = static_cast<float>(curr->cmeshnode[i].x);
            coords[i * 2 + 1] = static_cast<float>(curr->cmeshnode[i].y);
            potential[i] = static_cast<float>(curr->cmeshnode[i].V.re);
        }
        std::vector<int32_t> tris(curr->cmeshelem.size() * 3);
        std::vector<int32_t> lbls(curr->cmeshelem.size());
        for (size_t i = 0; i < curr->cmeshelem.size(); ++i) {
            tris[i * 3] = curr->cmeshelem[i].p[0];
            tris[i * 3 + 1] = curr->cmeshelem[i].p[1];
            tris[i * 3 + 2] = curr->cmeshelem[i].p[2];
            lbls[i] = curr->cmeshelem[i].lbl;
        }
        res.set("coords", toFloat32ArrayDirect(coords));
        res.set("triangles", toInt32Array(tris));
        res.set("elementLabels", toInt32Array(lbls));
        res.set("potential", toFloat32ArrayDirect(potential));
        res.set("potentialMin", curr->A_lb);
        res.set("potentialMax", curr->A_ub);

        val circs = val::array();
        for (size_t i = 0; i < curr->circproplist.size(); ++i) {
            val c = val::object();
            c.set("name", curr->circproplist[i].CircName);
            c.set("voltage", ccomplexObj(curr->circproplist[i].V));
            c.set("current", ccomplexObj(curr->circproplist[i].q));
            c.set("type", curr->circproplist[i].CircType);
            circs.set(i, c);
        }
        res.set("circuits", circs);
        res.set("airGaps", val::array());

        val labelMeta = val::array();
        for (size_t i = 0; i < curr->labellist.size(); ++i) {
            val l = val::object();
            l.set("index", static_cast<int>(i));
            l.set("x", curr->labellist[i].x);
            l.set("y", curr->labellist[i].y);
            l.set("inGroup", curr->labellist[i].InGroup);
            int bt = curr->labellist[i].BlockType;
            l.set("material", (bt >= 0 && bt < (int)curr->blockproplist.size()) ? curr->blockproplist[bt].BlockName : "<None>");
            labelMeta.set(i, l);
        }
        res.set("labels", labelMeta);
        return res;
    }
};

val getVersionInfo() {
    val o = val::object();
    o.set("version", std::string(femm_version()));
    o.set("build", std::string(femm_build()));
    return o;
}

} // namespace

EMSCRIPTEN_BINDINGS(femm_core_module) {
    emscripten::function("getVersionInfo", &getVersionInfo);
    emscripten::function("parseDocument", &parseDocument);
    emscripten::function("serializeDocument", &serializeDocument);
    emscripten::function("enforcePSLG", &enforcePSLG);
    emscripten::function("importDXF", &importDXF);
    emscripten::function("exportDXF", &exportDXF);
    emscripten::function("createOpenBoundary", &createOpenBoundary);
    emscripten::function("meshPreview", &meshPreview);

    emscripten::class_<SolutionSession>("SolutionSession")
        .constructor<>()
        .function("clear", &SolutionSession::clear)
        .function("load", &SolutionSession::load)
        .function("getFieldValues", &SolutionSession::getFieldValues)
        .function("getVectorField", &SolutionSession::getVectorField)
        .function("getPointValues", &SolutionSession::getPointValues)
        .function("computeBlockIntegrals", &SolutionSession::computeBlockIntegrals)
        .function("computeGapIntegrals", &SolutionSession::computeGapIntegrals)
        .function("computeLinePlot", &SolutionSession::computeLinePlot)
        .function("computeGapPlot", &SolutionSession::computeGapPlot);
}
