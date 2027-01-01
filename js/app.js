// Інтерактивний родинний портал (Apple/Editorial Light Style)
// D3.js v7 (Pinch-to-Zoom + SVG Cubic Bezier Tree) • Bottom Sheet Inspector • Visual Timeline • Leaflet Map • Panzoom Lightbox

let currentTab = "tree";
let currentPersonId = null;
let currentBranchFilter = "all";
const expandedCollateralCouples = new Set();
let coupleCollateralMap = new Map();
let activeLayout = { pos: {}, width: 4185, visibleIds: new Set() };
let activeCanvasWidth = 4185;
let treeLayoutAnimFrame = null;
let currentEraFilter = "all";
let currentMapBranch = "all";
let showMigrationRoutes = true;
let showLivingFullDates = false;

let d3ZoomBehavior = null;
let d3SvgSelection = null;
let leafletMap = null;
let leafletMarkers = {};
let leafletRouteLines = [];
let lightboxPanzoom = null;

let activeCryptoKey = null;
const decryptedBlobUrlCache = new Map();
const pendingBlobPromises = new Map();

const CARD_WIDTH = 228;
const CARD_HEIGHT = 86;

// ==================== HTML ESCAPING & SANITIZATION (DOM-XSS PROTECTION) ====================
function escapeHtml(val) {
  return String(val ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function linkifySafeHtml(escapedHtml) {
  return String(escapedHtml ?? "").replace(
    /\[([^\[\]]{1,140})\]\((https:\/\/[^\s)<>"']+)\)|(^|[\s(—–•·])(https:\/\/[^\s)<>"']+)/g,
    (match, mdLabel, mdUrl, prefix, rawUrl) => {
      if (mdUrl) {
        return `<a href="${mdUrl}" target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer" class="source-ext-link">${mdLabel} ↗</a>`;
      }
      const cleanUrl = rawUrl.replace(/[.,;:!?]+$/, "");
      const trail = rawUrl.slice(cleanUrl.length);
      return `${prefix}<a href="${cleanUrl}" target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer" class="source-ext-link">${cleanUrl} ↗</a>${trail}`;
    }
  );
}

function sanitizeHtml(val) {
  const escaped = escapeHtml(val);
  const formatted = escaped
    .replace(/&lt;strong&gt;/gi, "<strong>")
    .replace(/&lt;\/strong&gt;/gi, "</strong>")
    .replace(/&lt;em&gt;/gi, "<em>")
    .replace(/&lt;\/em&gt;/gi, "</em>")
    .replace(/&lt;br\s*\/?&gt;/gi, "<br />")
    .replace(
      /&lt;strong\s+class=&quot;([a-zA-Z0-9_\-\s]+)&quot;&gt;/gi,
      '<strong class="$1">'
    );
  return linkifySafeHtml(formatted);
}

function sanitizeCssColor(val, fallback = "#64748b") {
  const s = String(val ?? "").trim();
  if (/^#[0-9a-fA-F]{3,8}$/.test(s)) return s;
  if (/^rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}(?:\s*,\s*(?:0|1|0?\.\d+))?\s*\)$/.test(s)) return s;
  return fallback;
}

function maskLivingDatesInText(text, person) {
  const raw = String(text ?? "");
  if (!person || !person.isLiving || showLivingFullDates) return raw;
  return raw.replace(/\b(\d{1,2})\.(\d{2})\.(19\d{2}|20\d{2})\b/g, "$3");
}

// ==================== ENCRYPTED MEDIA ASSET LOADER (AES-256-GCM BLOB CACHE) ====================
const TRANSPARENT_PIXEL = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";
const ARCHIVE_BUNDLE_AAD = "family-archive-v4:bundle";
const ARCHIVE_BUNDLE_KEY_INFO = "family-archive-v4:bundle-key";
const ARCHIVE_MEDIA_KEY_INFO = "family-archive-v4:media-key";
const ALLOWED_BUNDLE_KEYS = [
  "BRANCH_META",
  "PEOPLE_DATA",
  "TREE_CONNECTIONS",
  "COUPLE_LINKS",
  "TIMELINE_EVENTS",
  "ARCHIVE_GALLERY_ITEMS",
  "MAP_LOCATIONS",
  "MIGRATION_ROUTES",
  "ORAL_LEGEND_STEPS",
  "ARCHIVE_CANDIDATES",
  "RESEARCH_DIRECTIONS",
  "GENERATION_BANDS",
  "PORTAL_UI_TEXTS",
  "ASSET_MANIFEST"
];

function getAssetAadBytes(binRelPath) {
  return new TextEncoder().encode("family-archive-v4:asset:" + binRelPath);
}

function base64ToBytes(b64) {
  const bin = atob(b64);
  const arr = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    arr[i] = bin.charCodeAt(i);
  }
  return arr;
}

async function resolveEncryptedAssetUrl(rawPath) {
  const cleanPath = String(rawPath || "").split("?")[0];
  if (!cleanPath) return "";
  if (decryptedBlobUrlCache.has(cleanPath)) {
    return decryptedBlobUrlCache.get(cleanPath);
  }
  if (pendingBlobPromises.has(cleanPath)) {
    return pendingBlobPromises.get(cleanPath);
  }

  const manifest = window.ASSET_MANIFEST || {};
  const entry = manifest[cleanPath];
  if (!entry || !entry.bin || !entry.iv || !activeCryptoKey) {
    return "";
  }

  const promise = (async () => {
    try {
      const resp = await fetch(entry.bin);
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const cipherBuffer = await resp.arrayBuffer();
      const ivBytes = base64ToBytes(entry.iv);
      const additionalData = getAssetAadBytes(entry.bin);
      const plainBuffer = await window.crypto.subtle.decrypt(
        { name: "AES-GCM", iv: ivBytes, additionalData },
        activeCryptoKey,
        cipherBuffer
      );
      if (plainBuffer.byteLength < 4) throw new Error("Invalid padded asset");
      const realLen = new DataView(plainBuffer).getUint32(0, false);
      if (realLen <= 0 || realLen > plainBuffer.byteLength - 4) throw new Error("Invalid asset length header");
      const unpadded = plainBuffer.slice(4, 4 + realLen);
      const blob = new Blob([unpadded], { type: entry.mime || "image/jpeg" });
      const blobUrl = URL.createObjectURL(blob);
      decryptedBlobUrlCache.set(cleanPath, blobUrl);
      return blobUrl;
    } catch (e) {
      return "";
    } finally {
      pendingBlobPromises.delete(cleanPath);
    }
  })();

  pendingBlobPromises.set(cleanPath, promise);
  return promise;
}

function setEncryptedImgSrc(imgEl, rawPath) {
  if (!imgEl) return;
  const cleanPath = String(rawPath || "").split("?")[0];
  if (!cleanPath) {
    imgEl.removeAttribute("src");
    return;
  }
  imgEl.setAttribute("data-enc-src", cleanPath);
  if (decryptedBlobUrlCache.has(cleanPath)) {
    imgEl.src = decryptedBlobUrlCache.get(cleanPath);
    return;
  }
  imgEl.src = TRANSPARENT_PIXEL;
  resolveEncryptedAssetUrl(cleanPath).then(blobUrl => {
    if (blobUrl && imgEl.getAttribute("data-enc-src") === cleanPath) {
      imgEl.src = blobUrl;
    }
  });
}

function hydrateEncryptedImages(container) {
  if (!container) return;
  container.querySelectorAll("img[data-enc-src]").forEach(imgEl => {
    const path = imgEl.getAttribute("data-enc-src");
    if (path) setEncryptedImgSrc(imgEl, path);
  });
}

// ==================== D3.JS + SVG + HTML HYBRID INTERACTIVE TREE ====================
const LAYOUT_SPOUSE_DX = 285;
const LAYOUT_SIBLING_DX = 264;
const LAYOUT_MIN_GAP = 276;

function getGenerationBands() {
  return window.GENERATION_BANDS || [];
}

function getCoupleKey(idA, idB) {
  return idA < idB ? `${idA}|${idB}` : `${idB}|${idA}`;
}

function rebuildCoupleCollateralMap() {
  const map = new Map();
  const P = window.PEOPLE_DATA || {};
  const C = window.TREE_CONNECTIONS || [];
  const L = window.COUPLE_LINKS || [];

  L.forEach(cl => {
    const key = getCoupleKey(cl.a, cl.b);
    const colChildren = Object.values(P).filter(p =>
      p.isCollateral &&
      C.some(c => c.from === cl.a && c.to === p.id) &&
      C.some(c => c.from === cl.b && c.to === p.id)
    ).sort((u, v) => (u.x || 0) - (v.x || 0));

    if (colChildren.length > 0) {
      const descendants = [];
      const collectDesc = (pid) => {
        C.filter(c => c.from === pid).forEach(c => {
          const ch = P[c.to];
          if (ch && ch.isCollateral && !descendants.includes(ch)) {
            descendants.push(ch);
            collectDesc(ch.id);
          }
        });
      };
      colChildren.forEach(ch => collectDesc(ch.id));

      const directChild = Object.values(P).find(p =>
        !p.isCollateral &&
        C.some(c => c.from === cl.a && c.to === p.id) &&
        C.some(c => c.from === cl.b && c.to === p.id)
      );

      map.set(key, {
        key,
        a: cl.a,
        b: cl.b,
        directChildId: directChild ? directChild.id : null,
        children: colChildren,
        descendants,
        allCollateralIds: [...colChildren.map(c => c.id), ...descendants.map(d => d.id)],
        totalCount: colChildren.length + descendants.length
      });
    }
  });

  coupleCollateralMap = map;
  return map;
}

function findOwningCoupleKeyForCollateral(personId) {
  if (!coupleCollateralMap.size) rebuildCoupleCollateralMap();
  for (const [key, info] of coupleCollateralMap.entries()) {
    if (info.allCollateralIds.includes(personId)) return key;
  }
  return null;
}

function computeTreeLayoutForSet(expandedSet) {
  const P = window.PEOPLE_DATA || {};
  const C = window.TREE_CONNECTIONS || [];
  const L = window.COUPLE_LINKS || [];
  if (!Object.keys(P).length) {
    return { pos: {}, width: 4185, visibleIds: new Set() };
  }
  if (!coupleCollateralMap.size) rebuildCoupleCollateralMap();

  const sideMap = {};
  L.forEach(cl => {
    const pA = P[cl.a];
    const pB = P[cl.b];
    if (!pA || !pB) return;
    if ((pA.x || 0) <= (pB.x || 0)) {
      sideMap[pA.id] = -1;
      sideMap[pB.id] = 1;
    } else {
      sideMap[pB.id] = -1;
      sideMap[pA.id] = 1;
    }
  });

  function buildSubtree(pid) {
    const person = P[pid];
    const nodes = { [pid]: 0 };
    const minByGen = { [person.gen]: 0 };
    const maxByGen = { [person.gen]: 0 };

    const addPoint = (id, gen, x, recordNode = true) => {
      if (recordNode && id) nodes[id] = x;
      if (minByGen[gen] === undefined || x < minByGen[gen]) minByGen[gen] = x;
      if (maxByGen[gen] === undefined || x > maxByGen[gen]) maxByGen[gen] = x;
    };

    const inc = C.filter(c => c.to === pid && P[c.from] && !P[c.from].isCollateral)
      .map(c => P[c.from])
      .sort((a, b) => (a.x || 0) - (b.x || 0));

    if (inc.length === 1) {
      const sub = buildSubtree(inc[0].id);
      Object.entries(sub.nodes).forEach(([id, x]) => addPoint(id, P[id].gen, x, true));
      Object.entries(sub.minByGen).forEach(([g, x]) => addPoint(null, Number(g), x, false));
      Object.entries(sub.maxByGen).forEach(([g, x]) => addPoint(null, Number(g), x, false));
    } else if (inc.length === 3) {
      [-LAYOUT_SPOUSE_DX, 0, LAYOUT_SPOUSE_DX].forEach((dx, idx) => {
        const sub = buildSubtree(inc[idx].id);
        Object.entries(sub.nodes).forEach(([id, x]) => addPoint(id, P[id].gen, x + dx, true));
        Object.entries(sub.minByGen).forEach(([g, x]) => addPoint(null, Number(g), x + dx, false));
        Object.entries(sub.maxByGen).forEach(([g, x]) => addPoint(null, Number(g), x + dx, false));
      });
    } else if (inc.length === 2) {
      const pL = inc[0];
      const pR = inc[1];
      const subL = buildSubtree(pL.id);
      const subR = buildSubtree(pR.id);
      let sep = LAYOUT_SPOUSE_DX;
      Object.keys(subL.maxByGen).forEach(g => {
        if (subR.minByGen[g] !== undefined) {
          const req = subL.maxByGen[g] - subR.minByGen[g] + LAYOUT_MIN_GAP;
          if (req > sep) sep = req;
        }
      });
      const offL = -sep / 2;
      const offR = sep / 2;
      Object.entries(subL.nodes).forEach(([id, x]) => addPoint(id, P[id].gen, x + offL, true));
      Object.entries(subL.minByGen).forEach(([g, x]) => addPoint(null, Number(g), x + offL, false));
      Object.entries(subL.maxByGen).forEach(([g, x]) => addPoint(null, Number(g), x + offL, false));
      Object.entries(subR.nodes).forEach(([id, x]) => addPoint(id, P[id].gen, x + offR, true));
      Object.entries(subR.minByGen).forEach(([g, x]) => addPoint(null, Number(g), x + offR, false));
      Object.entries(subR.maxByGen).forEach(([g, x]) => addPoint(null, Number(g), x + offR, false));

      const cKey = getCoupleKey(pL.id, pR.id);
      if (expandedSet.has(cKey) && coupleCollateralMap.has(cKey)) {
        const info = coupleCollateralMap.get(cKey);
        const dir = sideMap[pid] || -1;
        const ordered = dir === -1 ? [...info.children].reverse() : [...info.children];
        ordered.forEach((sib, idx) => {
          const sibX = dir * (idx + 1) * LAYOUT_SIBLING_DX;
          addPoint(sib.id, sib.gen, sibX, true);
          const placeDesc = (parentColId, parentX, parentGen) => {
            const kids = C.filter(c => c.from === parentColId && P[c.to]?.isCollateral).map(c => P[c.to]);
            kids.forEach((k, kIdx) => {
              const kx = parentX + (kIdx - (kids.length - 1) / 2) * LAYOUT_SIBLING_DX;
              addPoint(k.id, k.gen, kx, true);
              for (let g = k.gen + 1; g < parentGen; g++) {
                addPoint(null, g, kx, false);
              }
              placeDesc(k.id, kx, k.gen);
            });
          };
          placeDesc(sib.id, sibX, sib.gen);
        });
      }
    }

    return { nodes, minByGen, maxByGen };
  }

  const allPeople = Object.values(P);
  const root = allPeople.find(p => p.branch === "root") || allPeople.slice().sort((a, b) => a.gen - b.gen)[0];
  const tree = buildSubtree(root.id);
  const allXs = Object.values(tree.nodes);
  const minX = Math.min(...allXs);
  const maxX = Math.max(...allXs);
  const leftMargin = 200;
  const shift = leftMargin - minX;
  const pos = {};
  Object.entries(tree.nodes).forEach(([id, x]) => {
    pos[id] = Math.round(x + shift);
  });
  const width = Math.max(2600, Math.round(maxX + shift + 200));
  return { pos, width, visibleIds: new Set(Object.keys(pos)) };
}

function refreshActiveTreeLayout() {
  activeLayout = computeTreeLayoutForSet(expandedCollateralCouples);
  activeCanvasWidth = activeLayout.width;
  return activeLayout;
}

function getPersonX(person, xOverrideMap = null) {
  if (!person) return 0;
  if (xOverrideMap && typeof xOverrideMap[person.id] === "number") {
    return xOverrideMap[person.id];
  }
  if (typeof activeLayout.pos[person.id] === "number") {
    return activeLayout.pos[person.id];
  }
  return person.x || 0;
}

function isNodeVisibleOnTree(person, visibleSetOverride = null) {
  if (!person) return false;
  const setToUse = visibleSetOverride || activeLayout.visibleIds;
  if (setToUse && setToUse.size > 0) {
    return setToUse.has(person.id);
  }
  return !person.isCollateral;
}

function updateCollateralToggleUi() {
  const btn = document.getElementById("toggleCollateralBtn");
  const labelAll = document.getElementById("branchLabelAll");
  const peopleList = Object.values(window.PEOPLE_DATA || {});
  if (!peopleList.length) return;
  if (!coupleCollateralMap.size) rebuildCoupleCollateralMap();

  const totalCouples = coupleCollateralMap.size;
  const totalCollateral = peopleList.filter(p => p.isCollateral).length;
  const visibleCount = peopleList.filter(p => isNodeVisibleOnTree(p)).length;
  const visibleCollateral = peopleList.filter(p => p.isCollateral && isNodeVisibleOnTree(p)).length;
  const allExpanded = totalCouples > 0 && expandedCollateralCouples.size >= totalCouples;
  const someExpanded = expandedCollateralCouples.size > 0 && !allExpanded;

  if (labelAll) {
    labelAll.textContent = `Усі гілки (${visibleCount})`;
  }
  if (btn) {
    btn.setAttribute("aria-pressed", allExpanded ? "true" : "false");
    if (allExpanded) {
      btn.className = "px-3 py-1.5 rounded-xl text-xs font-semibold bg-amber-500 text-slate-950 border border-amber-500 shadow-sm whitespace-nowrap transition flex items-center gap-1.5";
      btn.innerHTML = `<span>👥 Сховати бічних родичів (${totalCollateral}) ✓</span>`;
    } else if (someExpanded) {
      btn.className = "px-3 py-1.5 rounded-xl text-xs font-semibold bg-amber-100 hover:bg-amber-200/80 text-amber-950 border border-amber-400/90 whitespace-nowrap transition flex items-center gap-1.5";
      btn.innerHTML = `<span>👥 Усі бічні родичі (${visibleCollateral}/${totalCollateral})</span>`;
    } else {
      btn.className = "px-3 py-1.5 rounded-xl text-xs font-medium text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-200/90 whitespace-nowrap transition flex items-center gap-1.5";
      btn.innerHTML = `<span>👥 Показати бічних родичів (+${totalCollateral})</span>`;
    }
  }
}

function updateGenerationLabelsPosition(transform) {
  const svgEl = document.getElementById("treeSvgLayer");
  if (!svgEl || !transform) return;

  const { x, k } = transform;
  const maxStickyX = Math.max(480, activeCanvasWidth - 440);
  const stickyX = Math.min(Math.max(54, (-x + 22) / k), maxStickyX);

  svgEl.querySelectorAll(".gen-sticky-label").forEach(el => {
    el.setAttribute("x", String(stickyX));
  });

  svgEl.querySelectorAll(".gen-repeat-label").forEach(el => {
    const anchorX = Number(el.getAttribute("data-anchor-x") || 0);
    const dist = Math.abs(stickyX + 140 - anchorX);
    el.style.opacity = dist < 340 ? "0" : "0.72";
  });
}

function isPersonMatchingFilter(person, filter) {
  if (filter === "all") return true;
  if (filter === "direct") return Boolean(person.isDirectLine);
  if (person.branch === "root") return true;
  if (filter === "branch_2" && Boolean(person.alsoMatchesBranch2)) return true;
  return person.branch === filter;
}

let liveTreeBindings = { cards: [], curves: [], couples: [] };
let lastLiveFramePos = null;

function applyLiveTreePositions(xMap, alphaMap = null) {
  lastLiveFramePos = xMap ? { ...xMap } : null;
  liveTreeBindings.cards.forEach(item => {
    const cx = getPersonX(item.person, xMap);
    item.el.style.left = `${cx - CARD_WIDTH / 2}px`;
    if (alphaMap && alphaMap[item.person.id] !== undefined) {
      const a = alphaMap[item.person.id];
      item.el.style.opacity = String(item.dimmed ? a * 0.22 : a);
    } else if (!alphaMap) {
      item.el.style.opacity = "";
    }
  });

  liveTreeBindings.curves.forEach(item => {
    const x1 = item.getX1(xMap);
    const x2 = item.getX2(xMap);
    const midY = item.y1 + (item.y2 - item.y1) * 0.5;
    item.el.setAttribute("d", `M ${x1} ${item.y1} C ${x1} ${midY}, ${x2} ${midY}, ${x2} ${item.y2}`);
    if (alphaMap && alphaMap[item.targetId] !== undefined) {
      item.el.setAttribute("stroke-opacity", String(item.baseOpacity * alphaMap[item.targetId]));
    } else if (!alphaMap) {
      item.el.setAttribute("stroke-opacity", String(item.baseOpacity));
    }
  });

  liveTreeBindings.couples.forEach(item => {
    const xA = getPersonX(item.pA, xMap);
    const xB = getPersonX(item.pB, xMap);
    const midX = (xA + xB) / 2;
    item.lineA.setAttribute("x1", String(xA));
    item.lineA.setAttribute("x2", String(midX));
    item.lineB.setAttribute("x1", String(midX));
    item.lineB.setAttribute("x2", String(xB));
    item.badgeGroup.setAttribute("transform", `translate(${midX}, ${item.midY})`);
  });
}

function toggleCoupleCollateral(cKey) {
  const info = coupleCollateralMap.get(cKey);
  if (!info) return;

  if (treeLayoutAnimFrame) {
    cancelAnimationFrame(treeLayoutAnimFrame);
    treeLayoutAnimFrame = null;
  }

  const pA = PEOPLE_DATA[info.a];
  const pB = PEOPLE_DATA[info.b];
  const startPosSnapshot = lastLiveFramePos
    ? { ...activeLayout.pos, ...lastLiveFramePos }
    : { ...activeLayout.pos };
  const startLayout = {
    pos: startPosSnapshot,
    width: activeCanvasWidth || activeLayout.width,
    visibleIds: new Set(activeLayout.visibleIds)
  };
  const oldMidX = (pA && pB) ? (getPersonX(pA, startLayout.pos) + getPersonX(pB, startLayout.pos)) / 2 : null;

  const isCollapsing = expandedCollateralCouples.has(cKey);
  if (isCollapsing) {
    expandedCollateralCouples.delete(cKey);
    if (currentPersonId && info.allCollateralIds.includes(currentPersonId)) {
      closePersonSheet();
    }
  } else {
    expandedCollateralCouples.add(cKey);
  }

  const targetLayout = computeTreeLayoutForSet(expandedCollateralCouples);
  activeLayout = targetLayout;
  updateCollateralToggleUi();

  const newMidX = (pA && pB) ? (getPersonX(pA, targetLayout.pos) + getPersonX(pB, targetLayout.pos)) / 2 : null;

  const unionVisible = new Set([...startLayout.visibleIds, ...targetLayout.visibleIds]);
  const maxWidth = Math.max(startLayout.width, targetLayout.width);

  const directAnchorStart = info.directChildId && startLayout.pos[info.directChildId] !== undefined
    ? startLayout.pos[info.directChildId]
    : (oldMidX || 0);
  const directAnchorEnd = info.directChildId && targetLayout.pos[info.directChildId] !== undefined
    ? targetLayout.pos[info.directChildId]
    : (newMidX || 0);

  const fullStartPos = { ...startLayout.pos };
  const fullEndPos = { ...targetLayout.pos };
  info.allCollateralIds.forEach(cid => {
    if (fullStartPos[cid] === undefined) fullStartPos[cid] = directAnchorStart;
    if (fullEndPos[cid] === undefined) fullEndPos[cid] = directAnchorEnd;
  });

  renderTreeGraph({
    xOverrideMap: fullStartPos,
    visibleSetOverride: unionVisible,
    canvasWidthOverride: maxWidth
  });

  const viewportEl = document.getElementById("treeViewport");
  const startTransform = (viewportEl && typeof d3 !== "undefined") ? d3.zoomTransform(viewportEl) : null;
  const deltaTx = (startTransform && oldMidX !== null && newMidX !== null)
    ? (oldMidX - newMidX) * startTransform.k
    : 0;

  const durationMs = 360;
  const t0 = performance.now();

  const step = (now) => {
    const rawT = Math.min(1, (now - t0) / durationMs);
    const ease = 1 - Math.pow(1 - rawT, 3);

    const framePos = {};
    unionVisible.forEach(id => {
      const sx = fullStartPos[id] ?? fullEndPos[id] ?? 0;
      const ex = fullEndPos[id] ?? sx;
      framePos[id] = sx + (ex - sx) * ease;
    });

    const alphaMap = {};
    info.allCollateralIds.forEach(cid => {
      alphaMap[cid] = isCollapsing ? (1 - ease) : ease;
    });

    applyLiveTreePositions(framePos, alphaMap);

    if (startTransform && d3SvgSelection && d3ZoomBehavior && deltaTx !== 0) {
      const nextTransform = d3.zoomIdentity
        .translate(startTransform.x + deltaTx * ease, startTransform.y)
        .scale(startTransform.k);
      d3SvgSelection.call(d3ZoomBehavior.transform, nextTransform);
    }

    if (rawT < 1) {
      treeLayoutAnimFrame = requestAnimationFrame(step);
    } else {
      treeLayoutAnimFrame = null;
      lastLiveFramePos = null;
      activeCanvasWidth = targetLayout.width;
      if (isCollapsing) {
        renderTreeGraph();
      } else {
        applyLiveTreePositions(targetLayout.pos, null);
        lastLiveFramePos = null;
        const zoomLayerEl = document.getElementById("treeZoomLayer");
        const svgEl = document.getElementById("treeSvgLayer");
        const maxBandY = Math.max(1290, ...getGenerationBands().map(b => b.y || 0));
        const canvasHeight = maxBandY + 130;
        if (zoomLayerEl) {
          zoomLayerEl.style.width = `${targetLayout.width}px`;
          zoomLayerEl.style.height = `${canvasHeight}px`;
        }
        if (svgEl) {
          svgEl.setAttribute("width", String(targetLayout.width));
          svgEl.setAttribute("height", String(canvasHeight));
        }
      }
    }
  };

  treeLayoutAnimFrame = requestAnimationFrame(step);
}

function renderTreeGraph(renderOpts = null) {
  const svgEl = document.getElementById("treeSvgLayer");
  const nodesLayer = document.getElementById("treeNodesLayer");
  const zoomLayerEl = document.getElementById("treeZoomLayer");
  if (!svgEl || !nodesLayer) return;

  if (!coupleCollateralMap.size) rebuildCoupleCollateralMap();
  if (!Object.keys(activeLayout.pos).length) {
    refreshActiveTreeLayout();
  }

  const xMap = renderOpts?.xOverrideMap || activeLayout.pos;
  const visSet = renderOpts?.visibleSetOverride || activeLayout.visibleIds;
  const canvasWidth = renderOpts?.canvasWidthOverride || activeLayout.width;
  const maxBandY = Math.max(1290, ...getGenerationBands().map(b => b.y || 0));
  const canvasHeight = maxBandY + 130;
  activeCanvasWidth = canvasWidth;

  if (zoomLayerEl) {
    zoomLayerEl.style.width = `${canvasWidth}px`;
    zoomLayerEl.style.height = `${canvasHeight}px`;
  }
  svgEl.setAttribute("width", String(canvasWidth));
  svgEl.setAttribute("height", String(canvasHeight));

  svgEl.innerHTML = "";
  nodesLayer.innerHTML = "";
  liveTreeBindings = { cards: [], curves: [], couples: [] };
  updateCollateralToggleUi();

  // 1. Render subtle horizontal Generation Guide Bands & Guide Lines in SVG
  getGenerationBands().forEach((band, idx) => {
    const bandGroup = document.createElementNS("http://www.w3.org/2000/svg", "g");
    const bandTopY = band.y - 76;

    if (idx % 2 === 0) {
      const rect = document.createElementNS("http://www.w3.org/2000/svg", "rect");
      rect.setAttribute("x", "30");
      rect.setAttribute("y", String(bandTopY));
      rect.setAttribute("width", String(canvasWidth - 60));
      rect.setAttribute("height", "138");
      rect.setAttribute("rx", "24");
      rect.setAttribute("fill", "rgba(241, 245, 249, 0.55)");
      bandGroup.appendChild(rect);
    }

    const guideLine = document.createElementNS("http://www.w3.org/2000/svg", "line");
    guideLine.setAttribute("x1", "48");
    guideLine.setAttribute("y1", String(bandTopY));
    guideLine.setAttribute("x2", String(canvasWidth - 50));
    guideLine.setAttribute("y2", String(bandTopY));
    guideLine.setAttribute("stroke", "rgba(148, 163, 184, 0.28)");
    guideLine.setAttribute("stroke-width", "1");
    guideLine.setAttribute("stroke-dasharray", "4 6");
    bandGroup.appendChild(guideLine);

    svgEl.appendChild(bandGroup);
  });

  // 2. Render Smooth Cubic Bezier Parent -> Child Connections
  const connsByChild = {};
  TREE_CONNECTIONS.forEach(conn => {
    const pFrom = PEOPLE_DATA[conn.from];
    const pTo = PEOPLE_DATA[conn.to];
    if (!isNodeVisibleOnTree(pFrom, visSet) || !isNodeVisibleOnTree(pTo, visSet)) return;
    if (!connsByChild[conn.to]) connsByChild[conn.to] = [];
    connsByChild[conn.to].push(conn);
  });

  const findCoupleLink = (id1, id2) => COUPLE_LINKS.find(
    c => (c.a === id1 && c.b === id2) || (c.a === id2 && c.b === id1)
  );

  const drawCurve = ({ targetId, getX1, y1, getX2, y2, branch, isDirect, isStep, dimmed }) => {
    const meta = BRANCH_META[branch] || BRANCH_META.branch_1;
    const x1 = getX1(xMap);
    const x2 = getX2(xMap);
    const midY = y1 + (y2 - y1) * 0.5;
    const pathData = `M ${x1} ${y1} C ${x1} ${midY}, ${x2} ${midY}, ${x2} ${y2}`;

    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("d", pathData);
    path.setAttribute("fill", "none");
    path.setAttribute("stroke", sanitizeCssColor(meta.color));

    const isHighlightedDirect = isDirect && (currentBranchFilter === "direct" || currentBranchFilter === "all");
    const baseOpacity = dimmed ? 0.12 : (isStep ? 0.55 : 0.82);
    path.setAttribute("stroke-width", isHighlightedDirect ? "3" : "2.2");
    path.setAttribute("stroke-opacity", String(baseOpacity));

    if (isStep) {
      path.setAttribute("stroke-dasharray", "5 5");
    } else if (isDirect && currentBranchFilter === "direct") {
      path.setAttribute("class", "direct-line-animated");
    }

    svgEl.appendChild(path);
    liveTreeBindings.curves.push({ el: path, targetId, getX1, y1, getX2, y2, baseOpacity });
  };

  Object.entries(connsByChild).forEach(([targetId, conns]) => {
    const target = PEOPLE_DATA[targetId];
    if (!target || !isNodeVisibleOnTree(target, visSet)) return;
    const y2 = target.y - CARD_HEIGHT / 2 + 2;
    const matchTarget = isPersonMatchingFilter(target, currentBranchFilter);

    // Special case: node with 3 incoming step connections (oral tradition + indirect record)
    if (conns.length === 3) {
      const sortedParents = conns.map(c => PEOPLE_DATA[c.from]).filter(Boolean).sort((a, b) => (a.x || 0) - (b.x || 0));
      if (sortedParents.length === 3) {
        const [pLeft, pMid, pRight] = sortedParents;
        const dimmedLeft = !(
          (isPersonMatchingFilter(pLeft, currentBranchFilter) || isPersonMatchingFilter(pMid, currentBranchFilter)) &&
          matchTarget
        );
        drawCurve({
          targetId,
          getX1: (m) => (getPersonX(pLeft, m) + getPersonX(pMid, m)) / 2,
          y1: (pLeft.y + pMid.y) / 2 + 12,
          getX2: (m) => getPersonX(target, m),
          y2,
          branch: conns[0].branch || "branch_1",
          isDirect: false,
          isStep: true,
          dimmed: dimmedLeft
        });
        const dimmedRight = !(
          (isPersonMatchingFilter(pMid, currentBranchFilter) || isPersonMatchingFilter(pRight, currentBranchFilter)) &&
          matchTarget
        );
        drawCurve({
          targetId,
          getX1: (m) => (getPersonX(pMid, m) + getPersonX(pRight, m)) / 2,
          y1: (pMid.y + pRight.y) / 2 + 12,
          getX2: (m) => getPersonX(target, m),
          y2,
          branch: conns[0].branch || "branch_1",
          isDirect: false,
          isStep: true,
          dimmed: dimmedRight
        });
        return;
      }
    }

    // Two parents connected by a marriage node
    if (conns.length === 2) {
      const p1 = PEOPLE_DATA[conns[0].from];
      const p2 = PEOPLE_DATA[conns[1].from];
      const couple = p1 && p2 ? findCoupleLink(p1.id, p2.id) : null;
      if (couple && p1 && p2) {
        const match1 = isPersonMatchingFilter(p1, currentBranchFilter);
        const match2 = isPersonMatchingFilter(p2, currentBranchFilter);
        const matchParents = match1 || match2;
        const anyDirect = conns.some(c => c.isDirect);
        let chosenBranch = (conns.find(c => c.isDirect) || conns[0]).branch;
        if (currentBranchFilter !== "all" && currentBranchFilter !== "direct" && matchParents && matchTarget) {
          chosenBranch = currentBranchFilter;
        }
        drawCurve({
          targetId,
          getX1: (m) => (getPersonX(p1, m) + getPersonX(p2, m)) / 2,
          y1: (p1.y + p2.y) / 2 + 12,
          getX2: (m) => getPersonX(target, m),
          y2,
          branch: chosenBranch,
          isDirect: anyDirect,
          isStep: conns.some(c => c.type === "step"),
          dimmed: !(matchParents && matchTarget)
        });
        return;
      }
    }

    // Single parent -> child
    conns.forEach(conn => {
      const source = PEOPLE_DATA[conn.from];
      if (!source || !isNodeVisibleOnTree(source, visSet)) return;
      const matchSource = isPersonMatchingFilter(source, currentBranchFilter);
      drawCurve({
        targetId,
        getX1: (m) => getPersonX(source, m),
        y1: source.y + CARD_HEIGHT / 2 - 2,
        getX2: (m) => getPersonX(target, m),
        y2,
        branch: conn.branch,
        isDirect: Boolean(conn.isDirect),
        isStep: conn.type === "step",
        dimmed: !(matchSource && matchTarget)
      });
    });
  });

  // 3. Render Couple horizontal connectors & interactive collateral badges on top of curve origins
  COUPLE_LINKS.forEach(cLink => {
    const pA = PEOPLE_DATA[cLink.a];
    const pB = PEOPLE_DATA[cLink.b];
    if (!isNodeVisibleOnTree(pA, visSet) || !isNodeVisibleOnTree(pB, visSet)) return;

    const matchA = isPersonMatchingFilter(pA, currentBranchFilter);
    const matchB = isPersonMatchingFilter(pB, currentBranchFilter);
    const anyMatch = matchA || matchB;

    const defaultMeta = BRANCH_META[cLink.branch] || BRANCH_META.branch_1;
    const activeMeta = (currentBranchFilter !== "all" && currentBranchFilter !== "direct" && BRANCH_META[currentBranchFilter])
      ? BRANCH_META[currentBranchFilter]
      : defaultMeta;

    const xA = getPersonX(pA, xMap);
    const xB = getPersonX(pB, xMap);
    const midX = (xA + xB) / 2;
    const midY = (pA.y + pB.y) / 2;

    const g = document.createElementNS("http://www.w3.org/2000/svg", "g");

    const lineA = document.createElementNS("http://www.w3.org/2000/svg", "line");
    lineA.setAttribute("x1", String(xA));
    lineA.setAttribute("y1", String(pA.y));
    lineA.setAttribute("x2", String(midX));
    lineA.setAttribute("y2", String(midY));
    lineA.setAttribute("stroke", sanitizeCssColor((matchA && !matchB) ? activeMeta.border : defaultMeta.border));
    lineA.setAttribute("stroke-width", "2.5");
    lineA.setAttribute("stroke-opacity", matchA ? "1" : "0.12");
    lineA.setAttribute("stroke-dasharray", cLink.badge === "✦" ? "5 4" : "none");
    g.appendChild(lineA);

    const lineB = document.createElementNS("http://www.w3.org/2000/svg", "line");
    lineB.setAttribute("x1", String(midX));
    lineB.setAttribute("y1", String(midY));
    lineB.setAttribute("x2", String(xB));
    lineB.setAttribute("y2", String(pB.y));
    lineB.setAttribute("stroke", sanitizeCssColor((matchB && !matchA) ? activeMeta.border : defaultMeta.border));
    lineB.setAttribute("stroke-width", "2.5");
    lineB.setAttribute("stroke-opacity", matchB ? "1" : "0.12");
    lineB.setAttribute("stroke-dasharray", cLink.badge === "✦" ? "5 4" : "none");
    g.appendChild(lineB);

    const cKey = getCoupleKey(cLink.a, cLink.b);
    const colInfo = coupleCollateralMap.get(cKey);
    const badgeGroup = document.createElementNS("http://www.w3.org/2000/svg", "g");
    badgeGroup.setAttribute("transform", `translate(${midX}, ${midY})`);

    if (colInfo && colInfo.totalCount > 0) {
      const isExpanded = expandedCollateralCouples.has(cKey);
      const count = colInfo.totalCount;
      badgeGroup.setAttribute("class", `couple-toggle-pill ${!anyMatch ? "tree-link-dimmed" : ""}`.trim());
      badgeGroup.setAttribute("role", "button");
      badgeGroup.setAttribute("aria-expanded", isExpanded ? "true" : "false");

      const titleEl = document.createElementNS("http://www.w3.org/2000/svg", "title");
      titleEl.textContent = isExpanded
        ? `Згорнути бічних родичів цієї сім'ї (${count})`
        : `Показати бічних родичів цієї сім'ї (+${count})`;
      badgeGroup.appendChild(titleEl);

      const pill = document.createElementNS("http://www.w3.org/2000/svg", "rect");
      pill.setAttribute("x", "-24");
      pill.setAttribute("y", "-12");
      pill.setAttribute("width", "48");
      pill.setAttribute("height", "24");
      pill.setAttribute("rx", "12");
      pill.setAttribute("fill", isExpanded ? "#f59e0b" : "#fffbeb");
      pill.setAttribute("stroke", isExpanded ? "#b45309" : "#d97706");
      pill.setAttribute("stroke-width", "1.8");
      badgeGroup.appendChild(pill);

      const iconText = document.createElementNS("http://www.w3.org/2000/svg", "text");
      iconText.setAttribute("x", "0");
      iconText.setAttribute("y", "3.8");
      iconText.setAttribute("text-anchor", "middle");
      iconText.setAttribute("font-size", "10.5");
      iconText.setAttribute("font-weight", "700");
      iconText.setAttribute("fill", isExpanded ? "#0f172a" : "#92400e");
      iconText.textContent = `${cLink.badge} ${isExpanded ? "−" : "+"}${count}`;
      badgeGroup.appendChild(iconText);

      ["mousedown", "touchstart"].forEach(evt => {
        badgeGroup.addEventListener(evt, (e) => e.stopPropagation(), { passive: true });
      });
      badgeGroup.addEventListener("click", (e) => {
        e.stopPropagation();
        toggleCoupleCollateral(cKey);
      });
    } else {
      if (!anyMatch) badgeGroup.setAttribute("class", "tree-link-dimmed");

      const circle = document.createElementNS("http://www.w3.org/2000/svg", "circle");
      circle.setAttribute("cx", "0");
      circle.setAttribute("cy", "0");
      circle.setAttribute("r", "12");
      circle.setAttribute("fill", "#ffffff");
      circle.setAttribute("stroke", sanitizeCssColor((matchA !== matchB) ? activeMeta.border : defaultMeta.border));
      circle.setAttribute("stroke-width", "2");
      badgeGroup.appendChild(circle);

      const iconText = document.createElementNS("http://www.w3.org/2000/svg", "text");
      iconText.setAttribute("x", "0");
      iconText.setAttribute("y", "4");
      iconText.setAttribute("text-anchor", "middle");
      iconText.setAttribute("font-size", "11");
      iconText.textContent = cLink.badge;
      badgeGroup.appendChild(iconText);
    }

    g.appendChild(badgeGroup);
    svgEl.appendChild(g);
    liveTreeBindings.couples.push({ pA, pB, midY, lineA, lineB, badgeGroup });
  });

  // 3.5. Render Generation Coordinate Labels above Bezier lines
  const repeatMarkers = [];
  for (let rx = 1480; rx < canvasWidth - 520; rx += 1300) {
    repeatMarkers.push({ x: rx, anchor: "middle", anchorCenter: rx });
  }
  repeatMarkers.push({ x: canvasWidth - 70, anchor: "end", anchorCenter: canvasWidth - 160 });

  getGenerationBands().forEach(band => {
    const labelGroup = document.createElementNS("http://www.w3.org/2000/svg", "g");
    const labelY = band.y - 56;

    const text = document.createElementNS("http://www.w3.org/2000/svg", "text");
    text.setAttribute("class", "gen-sticky-label");
    text.setAttribute("x", "54");
    text.setAttribute("y", String(labelY));
    text.setAttribute("fill", "#64748b");
    text.setAttribute("font-size", "10.5");
    text.setAttribute("font-weight", "600");
    text.setAttribute("letter-spacing", "0.06em");
    text.setAttribute("style", "paint-order: stroke; stroke: rgba(248, 250, 252, 0.96); stroke-width: 5px; stroke-linejoin: round;");
    text.textContent = band.label.toUpperCase();
    labelGroup.appendChild(text);

    repeatMarkers.forEach(marker => {
      const repeatText = document.createElementNS("http://www.w3.org/2000/svg", "text");
      repeatText.setAttribute("class", "gen-repeat-label");
      repeatText.setAttribute("data-anchor-x", String(marker.anchorCenter));
      repeatText.setAttribute("x", String(marker.x));
      repeatText.setAttribute("y", String(labelY));
      repeatText.setAttribute("text-anchor", marker.anchor);
      repeatText.setAttribute("fill", "#94a3b8");
      repeatText.setAttribute("font-size", "10");
      repeatText.setAttribute("font-weight", "600");
      repeatText.setAttribute("letter-spacing", "0.05em");
      repeatText.setAttribute("style", "paint-order: stroke; stroke: rgba(248, 250, 252, 0.94); stroke-width: 4px; stroke-linejoin: round; transition: opacity 0.2s ease;");
      repeatText.textContent = band.shortLabel.toUpperCase();
      labelGroup.appendChild(repeatText);
    });

    svgEl.appendChild(labelGroup);
  });

  // 4. Render Crisp HTML Person Cards
  Object.values(PEOPLE_DATA).forEach(person => {
    if (!isNodeVisibleOnTree(person, visSet)) return;
    const effectiveBranch = (currentBranchFilter === "branch_2" && Boolean(person.alsoMatchesBranch2))
      ? "branch_2"
      : person.branch;
    const meta = BRANCH_META[effectiveBranch] || BRANCH_META.branch_1;
    const matched = isPersonMatchingFilter(person, currentBranchFilter);
    const isSelected = currentPersonId === person.id;

    const card = document.createElement("div");
    card.setAttribute("data-person-node", person.id);
    card.className = [
      "tree-node-card pointer-events-auto absolute rounded-2xl bg-white p-2.5 cursor-pointer flex items-center gap-2.5 border-2 shadow-sm",
      isSelected ? "tree-node-selected" : "",
      !matched ? "tree-node-dimmed" : ""
    ].join(" ");

    card.style.left = `${getPersonX(person, xMap) - CARD_WIDTH / 2}px`;
    card.style.top = `${person.y - CARD_HEIGHT / 2}px`;
    card.style.height = `${CARD_HEIGHT}px`;
    card.style.borderColor = isSelected ? "#d97706" : sanitizeCssColor(meta.border);

    if (person.branch === "root") {
      card.style.backgroundColor = "#0f172a";
      card.style.color = "#ffffff";
    } else if (person.isHypothesis) {
      card.style.borderStyle = "dashed";
      card.style.backgroundColor = "#fffdf5";
    }

    const displayShortName = maskLivingDatesInText(person.shortName, person);
    const displayFullName = maskLivingDatesInText(person.name, person);
    const displayRole = maskLivingDatesInText(person.role, person);
    const initial = escapeHtml((displayShortName || displayFullName || "Р").trim().charAt(0));
    const cleanPhoto = person.photo ? String(person.photo).split("?")[0] : "";
    const avatarHtml = cleanPhoto
      ? `<img data-enc-src="${escapeHtml(cleanPhoto)}" src="${TRANSPARENT_PIXEL}" alt="${escapeHtml(displayShortName)}" class="w-12 h-14 object-cover object-center rounded-xl border border-slate-200 flex-shrink-0 bg-slate-100" loading="lazy" />`
      : `<div class="w-11 h-12 rounded-xl flex items-center justify-center font-serif-editorial font-bold text-base flex-shrink-0 border" style="background-color: ${sanitizeCssColor(meta.bgLight)}; color: ${sanitizeCssColor(meta.badgeText)}; border-color: ${sanitizeCssColor(meta.border)}">${initial}</div>`;

    const isRoot = person.branch === "root";
    const nameColorClass = isRoot ? "text-white" : "text-slate-900";
    const subColorClass = isRoot ? "text-slate-300" : "text-slate-500";

    card.innerHTML = `
      ${avatarHtml}
      <div class="min-w-0 flex-1">
        <div class="flex items-center justify-between gap-1">
          <div class="flex items-center gap-1 min-w-0">
            <span class="text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded whitespace-nowrap" style="background-color: ${sanitizeCssColor(meta.badgeBg)}; color: ${sanitizeCssColor(meta.badgeText)}">
              ${escapeHtml(person.genRoman.replace(" покоління", " пок."))}
            </span>
            ${person.isHypothesis ? '<span class="text-[8.5px] font-bold px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 border border-amber-300/80 whitespace-nowrap" title="Ймовірно, не підтверджено">~ ймовірно</span>' : ''}
          </div>
          <div class="flex items-center gap-1 text-[10px]">
            ${person.photo && person.secondPhoto ? '<span title="2 архівні портрети (відкрийте картку)">📷×2</span>' : (person.photo ? '<span title="Є архівне фото">📷</span>' : '')}
            ${(person.docImage || (person.extraDocs && person.extraDocs.length > 0)) ? '<span title="Є оцифрований документ або архівний шифр">📜</span>' : ''}
          </div>
        </div>
        <div class="text-xs font-bold ${nameColorClass} leading-tight truncate mt-1" title="${escapeHtml(displayFullName)}">
          ${escapeHtml(displayShortName)}
        </div>
        <div class="text-[10.5px] ${subColorClass} leading-tight truncate mt-0.5">
          ${escapeHtml(displayRole)}
        </div>
      </div>
    `;

    card.addEventListener("click", (e) => {
      e.stopPropagation();
      selectPerson(person.id, { center: true, openSheet: true });
    });

    nodesLayer.appendChild(card);
    liveTreeBindings.cards.push({ el: card, person, dimmed: !matched });
  });

  hydrateEncryptedImages(nodesLayer);

  const viewportEl = document.getElementById("treeViewport");
  if (viewportEl && typeof d3 !== "undefined") {
    updateGenerationLabelsPosition(d3.zoomTransform(viewportEl));
  }
}

function initInteractiveTree() {
  const viewportEl = document.getElementById("treeViewport");
  const zoomLayerEl = document.getElementById("treeZoomLayer");
  const zoomLabelEl = document.getElementById("treeZoomLabel");
  if (!viewportEl || !zoomLayerEl || typeof d3 === "undefined") return;

  d3SvgSelection = d3.select(viewportEl);

  d3ZoomBehavior = d3.zoom()
    .scaleExtent([0.28, 2.4])
    .clickDistance(8)
    .on("zoom", (event) => {
      const { x, y, k } = event.transform;
      zoomLayerEl.style.transform = `translate3d(${x}px, ${y}px, 0) scale(${k})`;
      if (zoomLabelEl) {
        zoomLabelEl.textContent = `${Math.round(k * 100)}%`;
      }
      updateGenerationLabelsPosition(event.transform);
    });

  d3SvgSelection.call(d3ZoomBehavior).on("dblclick.zoom", null);

  viewportEl.addEventListener("click", (e) => {
    if (e.target === viewportEl || e.target.id === "treeZoomLayer" || e.target.id === "treeSvgLayer") {
      closePersonSheet();
    }
  });

  document.getElementById("treeZoomInBtn")?.addEventListener("click", () => {
    d3SvgSelection.transition().duration(260).call(d3ZoomBehavior.scaleBy, 1.25);
  });
  document.getElementById("treeZoomOutBtn")?.addEventListener("click", () => {
    d3SvgSelection.transition().duration(260).call(d3ZoomBehavior.scaleBy, 0.8);
  });
  document.getElementById("treeFitBtn")?.addEventListener("click", () => {
    fitTreeToFilter(currentBranchFilter, true);
  });

  rebuildCoupleCollateralMap();
  refreshActiveTreeLayout();
  renderTreeGraph();
  requestAnimationFrame(() => {
    fitTreeToFilter("all", false);
  });
}

function fitTreeToFilter(filter = "all", animate = true) {
  const viewportEl = document.getElementById("treeViewport");
  if (!viewportEl || !d3SvgSelection || !d3ZoomBehavior) return;

  const matchingNodes = Object.values(PEOPLE_DATA).filter(
    p => isNodeVisibleOnTree(p) && isPersonMatchingFilter(p, filter)
  );
  if (matchingNodes.length === 0) return;

  const minX = Math.min(...matchingNodes.map(p => getPersonX(p) - CARD_WIDTH / 2)) - 40;
  const maxX = Math.max(...matchingNodes.map(p => getPersonX(p) + CARD_WIDTH / 2)) + 40;
  const minY = Math.min(...matchingNodes.map(p => p.y - CARD_HEIGHT / 2)) - 70;
  const maxY = Math.max(...matchingNodes.map(p => p.y + CARD_HEIGHT / 2)) + 60;

  const boxWidth = Math.max(maxX - minX, 320);
  const boxHeight = Math.max(maxY - minY, 320);

  const vw = viewportEl.clientWidth || window.innerWidth;
  const vh = viewportEl.clientHeight || (window.innerHeight - 120);

  const scaleX = vw / boxWidth;
  const scaleY = vh / boxHeight;
  const k = Math.min(Math.max(Math.min(scaleX, scaleY) * 0.92, 0.28), 1.15);

  const centerX = (minX + maxX) / 2;
  const centerY = (minY + maxY) / 2;

  const tx = vw / 2 - centerX * k;
  const ty = vh / 2 - centerY * k + 14;

  const transform = d3.zoomIdentity.translate(tx, ty).scale(k);
  if (animate) {
    d3SvgSelection.transition().duration(550).ease(d3.easeCubicOut).call(d3ZoomBehavior.transform, transform);
  } else {
    d3SvgSelection.call(d3ZoomBehavior.transform, transform);
  }
}

function centerOnPerson(personId, animate = true) {
  const person = PEOPLE_DATA[personId];
  const viewportEl = document.getElementById("treeViewport");
  if (!person || !viewportEl || !d3SvgSelection || !d3ZoomBehavior) return;

  const vw = viewportEl.clientWidth || window.innerWidth;
  const vh = viewportEl.clientHeight || window.innerHeight;
  const isMobile = window.innerWidth < 768;

  const currentTransform = d3.zoomTransform(viewportEl);
  const targetK = Math.max(currentTransform.k, isMobile ? 0.88 : 0.95);

  const visibleCenterX = isMobile ? vw / 2 : (vw - 210) / 2;
  const visibleCenterY = isMobile ? vh * 0.28 : vh * 0.45;

  const tx = visibleCenterX - getPersonX(person) * targetK;
  const ty = visibleCenterY - person.y * targetK;

  const transform = d3.zoomIdentity.translate(tx, ty).scale(targetK);
  if (animate) {
    d3SvgSelection.transition().duration(520).ease(d3.easeCubicOut).call(d3ZoomBehavior.transform, transform);
  } else {
    d3SvgSelection.call(d3ZoomBehavior.transform, transform);
  }
}

// ==================== PERSON SHEET (BOTTOM SHEET / SLIDE-OVER DRAWER) ====================
function getConnectedRelatives(personId) {
  const relatives = [];
  const seen = new Set();

  TREE_CONNECTIONS.forEach(conn => {
    if (conn.to === personId && PEOPLE_DATA[conn.from] && !seen.has(conn.from)) {
      seen.add(conn.from);
      const p = PEOPLE_DATA[conn.from];
      relatives.push({
        id: conn.from,
        group: "parents",
        rel: conn.parentLabel || "Батьки",
        isHyp: Boolean(p.isHypothesis) || conn.type === "step",
        person: p
      });
    }
  });

  COUPLE_LINKS.forEach(c => {
    const partnerId = c.a === personId ? c.b : (c.b === personId ? c.a : null);
    if (partnerId && PEOPLE_DATA[partnerId] && !seen.has(partnerId)) {
      seen.add(partnerId);
      const p = PEOPLE_DATA[partnerId];
      relatives.push({
        id: partnerId,
        group: "spouse",
        rel: c.badge === "✦" ? "За переказом" : "Подружжя",
        isHyp: Boolean(p.isHypothesis) || c.badge === "✦",
        person: p
      });
    }
  });

  TREE_CONNECTIONS.forEach(conn => {
    if (conn.from === personId && PEOPLE_DATA[conn.to] && !seen.has(conn.to)) {
      seen.add(conn.to);
      const p = PEOPLE_DATA[conn.to];
      relatives.push({
        id: conn.to,
        group: "children",
        rel: conn.label || "Діти",
        isHyp: Boolean(p.isHypothesis) || conn.type === "step",
        person: p
      });
    }
  });

  const parentIds = new Set(TREE_CONNECTIONS.filter(c => c.to === personId).map(c => c.from));
  if (parentIds.size > 0) {
    TREE_CONNECTIONS.forEach(conn => {
      if (parentIds.has(conn.from) && conn.to !== personId && PEOPLE_DATA[conn.to] && !seen.has(conn.to)) {
        seen.add(conn.to);
        const sib = PEOPLE_DATA[conn.to];
        const isHyp = Boolean(sib.isHypothesis) || conn.type === "step";
        relatives.push({
          id: conn.to,
          group: "siblings",
          rel: isHyp ? "Брат / сестра (ймовірно)" : "Брат / сестра",
          isHyp,
          person: sib
        });
      }
    });
  }

  return relatives;
}

function extractPersonEditorialMeta(person) {
  let cleanName = String(person.name || "").trim();
  const extraNotes = [];

  cleanName = cleanName.replace(/\s*\(нар\.\s*[^)]+\)/g, "");

  const dashOutside = cleanName.match(/^([^(]+?(?:\([^)]{1,18}\))?)\s+—\s+(.+)$/);
  if (dashOutside) {
    cleanName = dashOutside[1].trim();
    extraNotes.push(dashOutside[2].trim());
  }

  const trailingParen = cleanName.match(/^(.*?)\s*\(([^()]+)\)\s*(та\s+.+)?$/);
  if (trailingParen) {
    const inside = trailingParen[2].trim();
    const after = (trailingParen[3] || "").trim();
    const isShortAlias = inside.split(/\s+/).length === 1 && /^[А-ЯІЇЄҐA-Z][а-яіїєґa-z-]+$/.test(inside);
    if (!isShortAlias) {
      cleanName = trailingParen[1].trim();
      extraNotes.unshift(inside);
      if (after) extraNotes.push(after);
    }
  }

  const marriedComma = cleanName.match(/^(.*?),\s*(у шлюбі\s+.+)$/i);
  if (marriedComma) {
    cleanName = marriedComma[1].trim();
    extraNotes.unshift(marriedComma[2].trim());
  }

  const roleStr = String(person.role || "").trim();
  const roleParts = roleStr.split(/\s*•\s*/).map(s => s.trim()).filter(Boolean);
  const primaryKinship = (roleParts[0] || person.genRoman)
    .replace(/\s*\((?:1[789]\d{2}|20\d{2}|нар\.|LVVA)[^)]*\)/gi, "")
    .trim();

  const subBits = [primaryKinship];
  const noteText = extraNotes.join("; ");
  const variantMatches = noteText.match(
    /(у дівоцтві\s+[^;,—]+|уродж\.\s+[^;,—]+|у шлюбі\s+[^;,—]+|«[^»]+»|та її донька\s+[^;,—]+|та брат-близнюк\s+[^;,—]+|\b[A-ZĀČĒĢĪĶĻŅŠŪŽ][a-zāčēģīķļņšūž]+\s+[A-ZĀČĒĢĪĶĻŅŠŪŽ][a-zāčēģīķļņšūž]+\b)/gi
  );
  if (variantMatches) {
    variantMatches.forEach(m => {
      const cleaned = m.trim();
      if (!subBits.some(b => b.toLowerCase().includes(cleaned.toLowerCase()))) {
        subBits.push(cleaned);
      }
    });
  }

  // Verification status badge
  const facts = String(person.facts || "");
  const isOralOnly = !TREE_CONNECTIONS.some(c => c.to === person.id) &&
    COUPLE_LINKS.some(cl => cl.a === person.id || cl.b === person.id) &&
    COUPLE_LINKS.every(cl => (cl.a !== person.id && cl.b !== person.id) || cl.badge === "✦");

  let statusBadge = { text: "✓ Родинний архів", cls: "bg-sky-50 text-sky-800 border-sky-200/80" };
  if (isOralOnly || /за родинним переказом/i.test(roleStr)) {
    statusBadge = { text: "🗣️ Переказ", cls: "bg-amber-50 text-amber-900 border-amber-300/80" };
  } else if (person.isHypothesis) {
    statusBadge = { text: "~ Гіпотеза", cls: "bg-amber-50 text-amber-900 border-amber-300/80" };
  } else if (
    person.docImage ||
    (person.extraDocs && person.extraDocs.length > 0) ||
    /(ЦДІАК|ДАКО|ДАК\b|LVVA|ЦАМО|ГАПО|FamilySearch|IRO|метричн|свідоцтв|сповідн|ревіз)/i.test(facts)
  ) {
    statusBadge = { text: "✓ Архів", cls: "bg-emerald-50 text-emerald-800 border-emerald-200/80" };
  }

  // Passport Cell 1: Lifespan / Birth-Death Dates (Note: avoid ASCII-only \b around Cyrillic words!)
  const stripNonLifeDates = (s) => String(s || "")
    .replace(/\(\s*(?:шлюб|фото|розписи|ревізія)\s+[^)]+\)/gi, " ")
    .replace(/(?:^|[\s•,;])(?:шлюб|фото|розписи|ревізія)\s+[^);•,]+/gi, " ")
    .trim();

  const ownNameHead = String(person.name || "").split("—")[0];
  const primaryDateSources = [
    stripNonLifeDates(roleStr),
    stripNonLifeDates(ownNameHead),
    stripNonLifeDates(person.place || "")
  ];

  const lifeDatePatterns = [
    /187\[6 або 0\?\]\s*р\.н\./i,
    /(?:бл\.\s*|ор\.\s*|~)?(?:1[789]\d{2}|20[0-2]\d)\s*[–—-]\s*(?:†\s*)?(?:до\s+|після\s+)?(?:\d{1,2}(?:\/\d{1,2})?\.\d{2}\.)?(?:1[789]\d{2}|20[0-2]\d)/i,
    /(?:нар\.\s*|хрещ\.\s*)?\d{1,2}\.\d{1,2}\s*\(\d{1,2}\.\d{1,2}\)\s*(?:1[789]\d{2}|20[0-2]\d)/i,
    /(?:нар\.\s*|хрещ\.\s*)?\d{1,2}\s*(?:\/|\()\s*\d{1,2}\)?\.\d{2}\.(?:1[789]\d{2}|20[0-2]\d)(?:\s*[–—-]\s*†?\s*(?:1[789]\d{2}|20[0-2]\d))?/i,
    /(?:нар\.\s*|хрещ\.\s*)?\d{1,2}\.\d{2}\.(?:1[789]\d{2}|20[0-2]\d)(?:\s*[–—-]\s*†?\s*(?:1[789]\d{2}|20[0-2]\d))?/i,
    /(?:бл\.\s*|орієнтовно\s*|ор\.\s*|~)\s*(?:1[789]\d{2}|20[0-2]\d)(?:[–-](?:1[789]\d{2}|20[0-2]\d))?(?:\s*р\.н\.)?/i,
    /(?:нар\.\s*)?(?:1[789]\d{2}|20[0-2]\d)\s*р\.н\./i,
    /нар\.\s*(?:1[789]\d{2}|20[0-2]\d)/i,
    /†\s*(?:1[789]\d{2}|20[0-2]\d)(?:[–-](?:1[789]\d{2}|20[0-2]\d))?/i
  ];

  let dateLabel = "";
  for (const src of primaryDateSources) {
    for (const re of lifeDatePatterns) {
      const m = src.match(re);
      if (m) {
        dateLabel = m[0].replace(/^орієнтовно\s*/i, "ор. ").replace(/\s+/g, " ").trim();
        break;
      }
    }
    if (dateLabel) break;
  }
  if (!dateLabel) {
    const fallbackMatch = `${roleStr} ${person.place || ""}`.match(
      /(?:фото|шлюб|розписи|ревізія|узаконена)\s*(?:\d{1,2}(?:\/\d{1,2})?\.\d{2}\.)?(?:1[789]\d{2})(?:[–-](?:1[789]\d{2}))?/i
    );
    dateLabel = fallbackMatch ? fallbackMatch[0].trim() : person.genRoman.replace(" покоління", " пок.");
  }

  // Passport Cell 2: Occupation / Estate / Milestone
  let statusCell = "";
  const roleAndPlace = `${roleStr} ${person.place || ""}`;
  const uzakonInRole = roleStr.match(/узаконена\s+\d{4}/i);
  const profRules = [
    [/юрист,\s*старшина|народний суддя/i, "Юрист • суддя, старшина", `${roleStr} ${facts}`],
    [/прадід-лікар|диплом КМІ/i, "Військовий лікар (КМІ)", `${roleStr} ${facts}`],
    [/музтехнікум/i, "Музичний технікум", roleAndPlace],
    [/дворянин,\s*касир/i, "Дворянин • касир ст.", `${roleStr} ${ownNameHead}`],
    [/дворянин/i, "Дворянський стан", roleStr],
    [/бригадир шевців/i, "Майстер-шевець", facts],
    [/евакуювалася[^.]{0,40}взуттєвою/i, "Евакуація 1941", roleStr],
    [/токарна майстерня|токар(?:\s|$|[,.])/i, "Токар • майстерня", facts],
    [/політехнікум зв|електрозв|інженер[^.]{0,20}зв/i, "Бухгалтер • інженер зв'язку", facts],
    [/танко-технічн/i, "Офіцер • інженер", facts],
    [/театрознавиця/i, "Театрознавиця", roleAndPlace],
    [/авторка карти роду/i, "Авторка схеми роду", roleAndPlace],
    [/Материнська слава/i, "«Материнська слава»", roleStr],
    [/\(поштар\)/i, "Поштар контори", roleAndPlace],
    [/начальник поштово|поштово-телеграфн/i, "Поштово-телегр. служба", roleStr],
    [/селянин-власник/i, "Селянин-власник", `${roleStr} ${ownNameHead}`]
  ];
  if (uzakonInRole) {
    statusCell = "Узаконена 1906 • шлюб 1907";
  } else {
    for (const [re, label, target] of profRules) {
      if (re.test(target)) {
        statusCell = label;
        break;
      }
    }
  }
  if (!statusCell) {
    const marInRole = roleStr.match(/шлюб\s+[^)]+/i);
    const uzakonInRole = roleStr.match(/узаконена\s+\d{4}/i);
    if (marInRole) statusCell = marInRole[0].replace(/\)$/, "").trim();
    else if (uzakonInRole) statusCell = "Узаконена 1906 • шлюб 1907";
    else if (isOralOnly) statusCell = roleParts[1] || "Усний переказ";
    else if (person.branch === "root") statusCell = "Центр дерева роду";
    else if (person.isHypothesis) statusCell = "Дослідницька версія";
    else if (person.isCollateral) statusCell = "Бічна лінія роду";
    else if (/селян/i.test(facts.slice(0, 500))) statusCell = "Селянський стан";
    else statusCell = "Пряма лінія роду";
  }

  // Passport Cell 3: Clean Geography
  const cleanPlace = String(person.place || "Локація уточнюється")
    .replace(/\s*\((?:нар\.|фото\s|~\d|1[789]\d\d|розписи|театрознавиця|авторка)[^)]*\)/gi, "")
    .trim() || String(person.place || "—");

  return {
    cleanName: maskLivingDatesInText(cleanName, person),
    heroSubtitle: maskLivingDatesInText(subBits.join(" • "), person),
    statusBadge,
    dateLabel: maskLivingDatesInText(dateLabel, person),
    statusCell: maskLivingDatesInText(statusCell, person),
    cleanPlace: maskLivingDatesInText(cleanPlace, person)
  };
}

// ==================== 4-LEVEL EDITORIAL BIOGRAPHY RENDERER (VARIANT C) ====================
const BIO_NON_BREAK_ABBR = new Set([
  "м", "с", "вул", "бул", "пров", "просп", "пл", "ім", "свящ", "прот", "ряд",
  "кн", "кв", "буд", "арк", "зв", "об", "ф", "оп", "спр", "ч", "п", "див",
  "бл", "др", "проф", "доц", "ст", "н", "т", "тов", "держ", "губ", "пов", "вол",
  "обл", "р-ну", "р-н", "латв", "рос", "укр", "пол", "нім", "англ", "іт", "св"
]);

function splitBioSentences(text) {
  const sentences = [];
  let buf = "";
  let parenDepth = 0;
  let quoteDepth = 0;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    buf += ch;

    if (ch === "(") parenDepth++;
    else if (ch === ")" && parenDepth > 0) parenDepth--;
    else if (ch === "«") quoteDepth++;
    else if (ch === "»" && quoteDepth > 0) quoteDepth--;

    if ((ch === "." || ch === "!" || ch === "?") && parenDepth === 0 && quoteDepth === 0) {
      const next1 = text[i + 1];
      const next2 = text[i + 2];
      if (next1 === " " && next2 && /[А-ЯІЇЄҐA-Z0-9«]/.test(next2)) {
        if (ch === ".") {
          const wordMatch = buf.match(/([А-ЯІЇЄҐа-яіїєґA-Za-z-]+)\.$/);
          const prevWord = wordMatch ? wordMatch[1] : "";
          const prevLower = prevWord.toLowerCase();
          if (prevWord.length === 1 && /[А-ЯІЇЄҐA-Z]/.test(prevWord)) continue;
          const rest = text.slice(i + 2);
          if (prevLower === "р" || prevLower === "рр") {
            const beforeR = buf.slice(0, buf.length - prevWord.length - 1).trim();
            if (!/\d$/.test(beforeR)) continue;
            const nextWordMatch = rest.match(/^([А-ЯІЇЄҐа-яіїєґA-Za-z-]+)/);
            const nextWord = nextWordMatch ? nextWordMatch[1] : "";
            if (/(ської|ського|ських|ська|ське|УРСР|СРСР|РВК)$/.test(nextWord)) continue;
          }
          if (BIO_NON_BREAK_ABBR.has(prevLower)) {
            const isGeoEnd = ["обл", "губ", "пов", "вол", "р-ну", "р-н"].includes(prevLower);
            if (!isGeoEnd) continue;
            if (!/^(У |В |З |На |За |До |Після |Ймовірно|Серед |Діти|Батьки|Дружина|Чоловік|Примітка|Джерел|Трудовий|Починала|Учасник|Нагородж|Відзнач|Переїха|Незалежн|Працюва)/.test(rest)) {
              continue;
            }
          }
        }
        sentences.push(buf.trim());
        buf = "";
        i++;
      }
    }
  }
  if (buf.trim()) sentences.push(buf.trim());
  return sentences;
}

function formatBioLeadIn(text) {
  let escaped = linkifySafeHtml(escapeHtml(text));
  // Subtle italic highlight for verbatim historical quotes with old orthography or longer document excerpts
  escaped = escaped.replace(/«([^»]{32,})»/g, (full, inner) => {
    if (inner.includes("<a ")) return full;
    return `<em class="italic text-slate-800 bg-slate-100/85 px-1 rounded">«${inner}»</em>`;
  });
  if (/^Ймовірно,\s*не підтверджено[^:]{0,28}:/.test(escaped)) {
    return escaped.replace(/^(Ймовірно,\s*не підтверджено[^:]{0,28}:)(\s+)/, '<strong class="font-semibold text-amber-800">$1</strong>$2');
  }
  if (/^Підтверджено документом:/.test(escaped)) {
    return escaped.replace(/^(Підтверджено документом:)(\s+)/, '<strong class="font-semibold text-emerald-800">$1</strong>$2');
  }
  return escaped.replace(/^([А-ЯІЇЄҐA-Z][^:.!?]{1,52}:)(\s+)/, '<strong class="font-semibold text-slate-900">$1</strong>$2');
}

function extractMilestoneYearBadge(blockText) {
  const head = String(blockText || "").slice(0, 95);
  const full = String(blockText || "");
  const rangeMatch = head.match(/\b((?:1[789]\d{2}|20[0-2]\d)\s*[–-]\s*(?:1[789]\d{2}|20[0-2]\d))\b/);
  if (rangeMatch) return rangeMatch[1].replace(/\s+/g, "");

  const decadeMatch = head.match(/\b((?:1[89]\d0|20[012]0)-(?:х|ті|тих))\b/i);
  if (decadeMatch) return `${decadeMatch[1].slice(0, 4)}-ті`;

  const approxMatch = head.match(/(?:близько|бл\.|орієнтовно|~)\s*(1[789]\d{2}|20[0-2]\d)\b/i);
  if (approxMatch) return `~${approxMatch[1]}`;

  const headYear = head.match(/\b(1[789]\d{2}|20[0-2]\d)\b/);
  if (headYear) {
    const y1 = Number(headYear[1]);
    const allYears = Array.from(full.matchAll(/\b(1[789]\d{2}|20[0-2]\d)\b/g)).map(m => Number(m[1]));
    const maxY = allYears.length ? Math.max(...allYears) : y1;
    if (maxY > y1 && maxY - y1 <= 15 && full.length < 420) {
      return `${y1}–${maxY}`;
    }
    return String(y1);
  }
  return null;
}

function renderFormattedBiography(container, rawFacts, person = null) {
  if (!container) return;
  container.innerHTML = "";
  const text = maskLivingDatesInText(rawFacts, person).trim();
  if (!text) return;

  const meta = BRANCH_META[person?.branch] || BRANCH_META.branch_1;
  const rawBlocks = text.split(/\n\s*\n+/).map(b => b.trim()).filter(Boolean);

  const narrativeBlocks = [];
  const calloutBlocks = [];
  const archivalBlocks = [];
  let inArchivalSection = false;

  const pivotRe = /^(Діти\b|Відомі діти\b|Батьки\b|Дружина\b|Чоловік\b|Сестра\b|Брат\b|Серед дітей\b|Ймовірно, старшим|За фахом\b|Трудовий шлях\b|Починала трудовий шлях\b|Учасник\b|Нагороджен|Відзначен|До війни\b|У червні 1941\b|У липні 1941\b|24 червня 1941\b|В евакуації\b|Після війни\b|Після визволення\b|Переїхав|Незалежне підтвердження\b|На архівному знімку\b|На студійному портреті\b|У 1990-х\b|Указом\b|11 \(24\)|16 квітня 1945\b|23 квітня\b|У жовтні 1947\b|З вересня 1969\b|Окремо\b|За спогадами\b|За спогадом\b|За родинним переказом\b|На звороті\b|Шлюб офіційно\b|Статус\b)/;
  const sourceRe = /^(Джерело|Джерела|Архівне джерело|Першоджерело|Джерело для дати|Передшлюбна анкета LVVA)\s*[:—–\s]/i;
  const noteRe = /^(Примітка|Важлива примітка|Примітка для архівних пошуків|Застереження|Увага)\s*[:—–-]/i;

  rawBlocks.forEach(rawBlock => {
    if (/^Документи й подробиці:?$/i.test(rawBlock)) {
      inArchivalSection = true;
      return;
    }
    if (/^Можливо(?:\s*\([^)]{1,40}\))?\s*[:,]/i.test(rawBlock)) {
      calloutBlocks.push({ type: "hypothesis", text: rawBlock });
      return;
    }
    if (/^Застереження\s*:/i.test(rawBlock)) {
      calloutBlocks.push({ type: "note", text: rawBlock });
      return;
    }
    if (/^Сімейна історія\s*:/i.test(rawBlock)) {
      calloutBlocks.push({ type: "story", text: rawBlock });
      return;
    }

    if (inArchivalSection) {
      const sentences = splitBioSentences(rawBlock);
      const bodySents = [];
      sentences.forEach(s => {
        if (sourceRe.test(s)) {
          if (bodySents.length) {
            archivalBlocks.push({ type: "arch_body", text: bodySents.join(" ") });
            bodySents.length = 0;
          }
          archivalBlocks.push({ type: "source", text: s });
        } else if (noteRe.test(s)) {
          if (bodySents.length) {
            archivalBlocks.push({ type: "arch_body", text: bodySents.join(" ") });
            bodySents.length = 0;
          }
          calloutBlocks.push({ type: "note", text: s });
        } else {
          bodySents.push(s);
        }
      });
      if (bodySents.length) {
        archivalBlocks.push({ type: "arch_body", text: bodySents.join(" ") });
      }
      return;
    }

    const sentences = splitBioSentences(rawBlock);
    let current = [];
    let currentLen = 0;

    const flushCurrent = () => {
      if (current.length > 0) {
        narrativeBlocks.push({ type: "body", text: current.join(" ") });
        current = [];
        currentLen = 0;
      }
    };

    sentences.forEach((s, idx) => {
      if (sourceRe.test(s)) {
        flushCurrent();
        archivalBlocks.push({ type: "source", text: s });
        return;
      }
      if (noteRe.test(s)) {
        flushCurrent();
        calloutBlocks.push({ type: "note", text: s });
        return;
      }

      // Keep the very first Lead Summary crisp (1-2 short sentences, <= 215 chars)
      const isLeadEnd = narrativeBlocks.length === 0 && current.length >= 1 && (currentLen >= 135 || (currentLen + s.length) > 240);
      const isPivot = pivotRe.test(s);
      const shouldBreak = current.length > 0 && (
        isLeadEnd ||
        (isPivot && currentLen >= 110) ||
        (current.length >= 2 && currentLen >= 250) ||
        current.length >= 3
      );

      if (shouldBreak) {
        flushCurrent();
      }
      current.push(s);
      currentLen += s.length;
    });

    flushCurrent();
  });

  // Level 1: Lead Summary
  if (narrativeBlocks.length > 0) {
    const lead = narrativeBlocks[0];
    const leadEl = document.createElement("div");
    leadEl.className = "rounded-xl bg-slate-50/95 border border-slate-200/80 border-l-[3.5px] px-3.5 py-2.5 text-[13.5px] text-slate-900 leading-relaxed";
    leadEl.style.borderLeftColor = sanitizeCssColor(meta.color);
    leadEl.innerHTML = formatBioLeadIn(lead.text);
    container.appendChild(leadEl);
  }

  // Level 2: Chronological Milestones & Thematic Narrative
  const restBlocks = narrativeBlocks.slice(1);
  let activeRail = null;

  restBlocks.forEach(block => {
    const yearBadge = extractMilestoneYearBadge(block.text);
    if (yearBadge) {
      if (!activeRail) {
        activeRail = document.createElement("div");
        activeRail.className = "border-l-2 border-slate-200/90 ml-1.5 pl-3.5 space-y-2.5 py-0.5";
        container.appendChild(activeRail);
      }
      const item = document.createElement("div");
      item.className = "relative leading-relaxed text-[13.2px] text-slate-700";
      item.innerHTML = `
        <span class="absolute -left-[19.5px] top-1.5 w-2.5 h-2.5 rounded-full border-2 border-white shadow-sm" style="background-color: ${sanitizeCssColor(meta.color)}"></span>
        <span class="inline-block font-mono text-[10.5px] font-bold px-1.5 py-0.5 rounded-md bg-slate-100 text-slate-800 border border-slate-200/90 mr-1.5 align-baseline">${escapeHtml(yearBadge)}</span>${formatBioLeadIn(block.text)}
      `;
      activeRail.appendChild(item);
    } else {
      activeRail = null;
      const p = document.createElement("p");
      p.className = "leading-relaxed text-[13.2px] text-slate-700";
      p.innerHTML = formatBioLeadIn(block.text);
      container.appendChild(p);
    }
  });

  // Level 3: Semantic Callouts (Oral Family Stories, Hypotheses, Important Notes)
  calloutBlocks.forEach(block => {
    if (block.type === "story") {
      const box = document.createElement("div");
      box.className = "bg-amber-50/90 border border-amber-300/80 border-l-4 border-l-amber-500 rounded-xl px-3.5 py-2.5 text-[13px] text-amber-950 leading-relaxed";
      const cleaned = block.text.replace(/^Сімейна історія\s*:\s*/i, "");
      box.innerHTML = `<div class="text-[10px] font-bold uppercase tracking-wider text-amber-800 mb-1 flex items-center gap-1"><span>🗣️ Сімейна історія (усний переказ)</span></div><div>${formatBioLeadIn(cleaned)}</div>`;
      container.appendChild(box);
    } else if (block.type === "hypothesis") {
      const box = document.createElement("div");
      box.className = "bg-amber-50/60 border border-dashed border-amber-400/90 rounded-xl px-3.5 py-2.5 text-[13px] text-slate-800 leading-relaxed";
      box.innerHTML = `<div class="text-[10px] font-bold uppercase tracking-wider text-amber-800 mb-1 flex items-center gap-1"><span>🔎 Дослідницька гіпотеза</span></div><div>${formatBioLeadIn(block.text)}</div>`;
      container.appendChild(box);
    } else if (block.type === "note") {
      const box = document.createElement("div");
      box.className = "bg-slate-50 border-l-2 border-amber-400 rounded-r-xl px-3 py-2 text-[12.5px] text-slate-700 leading-relaxed";
      box.innerHTML = formatBioLeadIn(block.text);
      container.appendChild(box);
    }
  });

  // Level 4: Collapsible Archival Dossier (Documents, Ciphers & External Scan Links)
  if (archivalBlocks.length > 0) {
    const details = document.createElement("details");
    details.className = "editorial-acc bg-slate-50/90 border border-slate-200/90 rounded-2xl overflow-hidden mt-1";
    if (narrativeBlocks.length === 0) {
      details.open = true;
    }

    const hasExtLinks = archivalBlocks.some(b => /https:\/\//.test(b.text));
    const badgeHint = hasExtLinks ? "скани ↗" : `${archivalBlocks.length} зап.`;

    const summary = document.createElement("summary");
    summary.className = "px-3.5 py-2.5 cursor-pointer flex items-center justify-between gap-2 text-xs font-bold text-slate-700 hover:bg-slate-100/80 transition select-none";
    summary.innerHTML = `
      <span class="flex items-center gap-1.5 min-w-0">
        <span>📂 Архівні витяги, шифри та джерела</span>
        <span class="text-[10px] font-semibold px-1.5 py-0.5 rounded-md bg-white border border-slate-200 text-slate-600 whitespace-nowrap">${escapeHtml(badgeHint)}</span>
      </span>
      <span class="acc-chevron text-slate-500 transition-transform duration-200 text-[11px]">▾</span>
    `;
    details.appendChild(summary);

    const bodyWrap = document.createElement("div");
    bodyWrap.className = "px-3.5 pb-3 pt-2 border-t border-slate-200/70 space-y-2 text-[12.2px] text-slate-600 leading-relaxed";
    archivalBlocks.forEach(ab => {
      const div = document.createElement("div");
      if (ab.type === "source") {
        div.className = "bg-white border-l-2 border-slate-300 rounded-r-lg px-2.5 py-1.5 text-[11.8px] text-slate-600";
      }
      div.innerHTML = formatBioLeadIn(ab.text);
      bodyWrap.appendChild(div);
    });
    details.appendChild(bodyWrap);
    container.appendChild(details);
  }
}

function collectPersonDocuments(person) {
  const docs = [];
  const seenKey = new Set();

  if (person.docImage) {
    const cleanPath = String(person.docImage).split("?")[0];
    const meta = findPhotoDetails(person.docImage, person);
    const title = person.docTitle || meta.title || "Оцифрований документ";
    const desc = person.docDesc || meta.desc || "";
    const techNotes = person.docTechNotes !== undefined ? person.docTechNotes : (meta.techNotes || "");
    const photoLegend = meta.photoLegend || [];
    seenKey.add(`${cleanPath}::${title}`);
    docs.push({ img: person.docImage, cleanPath, title, desc, techNotes, photoLegend });
  }

  (person.extraDocs || []).forEach(ex => {
    if (!ex || (!ex.img && !ex.title)) return;
    if (!ex.img) {
      const title = ex.title || "Архівне джерело";
      const rawUrl = String(ex.url || "").trim();
      const safeUrl = /^https:\/\//.test(rawUrl) ? rawUrl : "";
      const key = `ext::${safeUrl}::${title}`;
      if (seenKey.has(key)) return;
      seenKey.add(key);
      docs.push({
        img: "",
        cleanPath: "",
        isExternalRef: true,
        url: safeUrl,
        title,
        desc: ex.desc || "",
        techNotes: ex.techNotes || "",
        photoLegend: []
      });
      return;
    }
    const cleanPath = String(ex.img).split("?")[0];
    const meta = findPhotoDetails(ex.img, person);
    const title = ex.title || meta.title || "Архівний документ";
    const key = `${cleanPath}::${title}`;
    if (seenKey.has(key)) return;
    seenKey.add(key);
    const desc = ex.desc !== undefined ? ex.desc : (meta.desc || "");
    const techNotes = ex.techNotes !== undefined ? ex.techNotes : (meta.techNotes || "");
    const photoLegend = meta.photoLegend || [];
    docs.push({ img: ex.img, cleanPath, title, desc, techNotes, photoLegend });
  });

  return docs;
}

function selectPerson(personId, options = { center: true, openSheet: true }) {
  const person = PEOPLE_DATA[personId];
  if (!person) return;
  if (person.isCollateral && !isNodeVisibleOnTree(person)) {
    const ownerCoupleKey = findOwningCoupleKeyForCollateral(personId);
    if (ownerCoupleKey) {
      expandedCollateralCouples.add(ownerCoupleKey);
    } else {
      coupleCollateralMap.forEach((_, k) => expandedCollateralCouples.add(k));
    }
    refreshActiveTreeLayout();
    renderTreeGraph();
  }
  currentPersonId = personId;

  document.querySelectorAll("[data-person-node]").forEach(el => {
    const id = el.getAttribute("data-person-node");
    const p = PEOPLE_DATA[id];
    const meta = BRANCH_META[p?.branch] || BRANCH_META.branch_1;
    if (id === personId) {
      el.classList.add("tree-node-selected");
      el.style.borderColor = "#d97706";
    } else {
      el.classList.remove("tree-node-selected");
      el.style.borderColor = sanitizeCssColor(meta.border);
    }
  });

  const quickSelect = document.getElementById("quickPersonSelect");
  if (quickSelect && quickSelect.value !== personId) {
    quickSelect.value = personId;
  }

  const meta = BRANCH_META[person.branch] || BRANCH_META.branch_1;
  const ed = extractPersonEditorialMeta(person);

  const genBadge = document.getElementById("sheetGenBadge");
  if (genBadge) {
    genBadge.textContent = person.genRoman;
    genBadge.style.backgroundColor = sanitizeCssColor(meta.badgeBg);
    genBadge.style.color = sanitizeCssColor(meta.badgeText);
  }

  const statusBadgeEl = document.getElementById("sheetStatusBadge");
  if (statusBadgeEl) {
    statusBadgeEl.textContent = ed.statusBadge.text;
    statusBadgeEl.className = `text-[10px] font-bold px-2 py-0.5 rounded-md border flex-shrink-0 ${ed.statusBadge.cls}`;
  }

  const nameEl = document.getElementById("sheetName");
  if (nameEl) nameEl.textContent = ed.cleanName;

  const roleSubEl = document.getElementById("sheetRoleSub");
  if (roleSubEl) roleSubEl.textContent = ed.heroSubtitle;

  const existingToggleBtn = document.getElementById("sheetToggleLivingDateBtn");
  if (existingToggleBtn) existingToggleBtn.remove();
  const datesEl = document.getElementById("sheetPassportDates");
  if (datesEl) {
    datesEl.textContent = ed.dateLabel;
    if (person.isLiving && datesEl.parentElement) {
      const toggleBtn = document.createElement("button");
      toggleBtn.type = "button";
      toggleBtn.id = "sheetToggleLivingDateBtn";
      toggleBtn.className = "mt-1 inline-flex items-center gap-1 text-[10px] font-semibold text-amber-700 hover:text-amber-900 bg-amber-50 hover:bg-amber-100 border border-amber-200/80 rounded-md px-1.5 py-0.5 transition";
      toggleBtn.textContent = showLivingFullDates ? "🙈 Сховати день" : "👁 Повна дата";
      toggleBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        showLivingFullDates = !showLivingFullDates;
        renderTreeGraph();
        selectPerson(personId, { center: false, openSheet: false });
      });
      datesEl.insertAdjacentElement("afterend", toggleBtn);
    }
  }

  const statusEl = document.getElementById("sheetPassportStatus");
  if (statusEl) statusEl.textContent = ed.statusCell;

  const placeEl = document.getElementById("sheetPassportPlace");
  if (placeEl) placeEl.textContent = ed.cleanPlace;

  const showMapBtn = document.getElementById("sheetShowOnMapBtn");
  if (showMapBtn) {
    if (person.mapLocId) {
      showMapBtn.classList.remove("hidden");
    } else {
      showMapBtn.classList.add("hidden");
    }
  }

  // Avatars
  const photoEl = document.getElementById("sheetPhoto");
  const secondPhotoEl = document.getElementById("sheetSecondPhoto");
  const fallbackEl = document.getElementById("sheetAvatarFallback");
  if (person.photo) {
    setEncryptedImgSrc(photoEl, person.photo);
    photoEl.alt = maskLivingDatesInText(person.shortName, person);
    photoEl.classList.remove("hidden");
    fallbackEl.classList.add("hidden");
  } else {
    photoEl.classList.add("hidden");
    fallbackEl.classList.remove("hidden");
    fallbackEl.textContent = (person.shortName || "Р").charAt(0);
    fallbackEl.style.backgroundColor = sanitizeCssColor(meta.bgLight);
    fallbackEl.style.color = sanitizeCssColor(meta.badgeText);
    fallbackEl.style.borderColor = sanitizeCssColor(meta.border);
  }
  if (secondPhotoEl) {
    if (person.secondPhoto) {
      setEncryptedImgSrc(secondPhotoEl, person.secondPhoto);
      secondPhotoEl.alt = maskLivingDatesInText(person.shortName, person);
      secondPhotoEl.classList.remove("hidden");
    } else {
      secondPhotoEl.classList.add("hidden");
    }
  }

  const heroWrapEl = document.getElementById("sheetHeroWrap");
  if (heroWrapEl) {
    heroWrapEl.className = person.secondPhoto
      ? "flex flex-col sm:flex-row sm:items-center gap-2.5 sm:gap-3"
      : "flex items-center gap-3";
  }

  const scrollBodyEl = document.getElementById("personSheetScrollBody");
  if (scrollBodyEl) {
    scrollBodyEl.scrollTop = 0;
  }

  // 3. Horizontal 1-Row Document Filmstrip + Optional Detailed Descriptions List
  const docs = collectPersonDocuments(person);
  const docsStripBox = document.getElementById("sheetDocsStripBox");
  const docsStrip = document.getElementById("sheetDocsStrip");
  const docsDetailList = document.getElementById("sheetDocsDetailList");
  const docsCountBadge = document.getElementById("sheetDocsCountBadge");
  const toggleDocsDetailBtn = document.getElementById("sheetToggleDocsDetailBtn");
  const docsNavGroup = document.getElementById("sheetDocsNavGroup");
  const docsPrevBtn = document.getElementById("sheetDocsPrevBtn");
  const docsNextBtn = document.getElementById("sheetDocsNextBtn");
  const docsHint = document.getElementById("sheetDocsHint");

  if (docsStripBox && docsStrip && docsDetailList) {
    docsStrip.innerHTML = "";
    docsStrip.scrollLeft = 0;
    docsDetailList.innerHTML = "";
    docsDetailList.classList.add("hidden");

    if (docs.length > 0) {
      docsStripBox.classList.remove("hidden");
      if (docsCountBadge) docsCountBadge.textContent = String(docs.length);
      if (docsHint) docsHint.classList.remove("hidden");

      const docsToggleCollapsedClass = "px-2.5 py-1 rounded-xl bg-amber-100/90 hover:bg-amber-200/90 text-amber-950 border border-amber-300 text-[11.5px] font-bold shadow-sm inline-flex items-center gap-1 transition whitespace-nowrap cursor-pointer";
      const docsToggleExpandedClass = "px-2.5 py-1 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 border border-amber-600 text-[11.5px] font-bold shadow-sm inline-flex items-center gap-1 transition whitespace-nowrap cursor-pointer";

      if (docsNavGroup) {
        if (docs.length > 2) {
          docsNavGroup.classList.remove("hidden");
          docsNavGroup.classList.add("inline-flex");
        } else {
          docsNavGroup.classList.add("hidden");
          docsNavGroup.classList.remove("inline-flex");
        }
      }
      if (docsPrevBtn) {
        docsPrevBtn.onclick = () => docsStrip.scrollBy({ left: -270, behavior: "smooth" });
      }
      if (docsNextBtn) {
        docsNextBtn.onclick = () => docsStrip.scrollBy({ left: 270, behavior: "smooth" });
      }

      if (toggleDocsDetailBtn) {
        toggleDocsDetailBtn.setAttribute("aria-expanded", "false");
        toggleDocsDetailBtn.className = docsToggleCollapsedClass;
        toggleDocsDetailBtn.textContent = `📋 Розгорнути описи (${docs.length}) ▾`;
        toggleDocsDetailBtn.onclick = () => {
          const isHidden = docsDetailList.classList.toggle("hidden");
          toggleDocsDetailBtn.setAttribute("aria-expanded", isHidden ? "false" : "true");
          toggleDocsDetailBtn.className = isHidden ? docsToggleCollapsedClass : docsToggleExpandedClass;
          toggleDocsDetailBtn.textContent = isHidden ? `📋 Розгорнути описи (${docs.length}) ▾` : "📋 Сховати описи ▴";
          if (docsHint) docsHint.classList.toggle("hidden", !isHidden);
        };
      }

      docs.forEach((doc, idx) => {
        const hasGroup = doc.photoLegend && doc.photoLegend.length > 0;
        const hasTech = Boolean(doc.techNotes);
        const detailCardId = `sheetDocDetail_${idx}`;

        if (doc.isExternalRef) {
          if (doc.url) {
            const extLinkEl = document.createElement("a");
            extLinkEl.href = doc.url;
            extLinkEl.target = "_blank";
            extLinkEl.rel = "noopener noreferrer";
            extLinkEl.referrerPolicy = "no-referrer";
            extLinkEl.className = "group w-[136px] flex-shrink-0 bg-white hover:bg-amber-50/60 rounded-xl border border-amber-200/90 hover:border-amber-400 p-1.5 text-left transition flex flex-col gap-1.5 shadow-sm";
            extLinkEl.title = doc.title;
            extLinkEl.innerHTML = `
              <div class="relative w-full h-[84px] rounded-lg bg-amber-50/80 border border-amber-200/80 flex flex-col items-center justify-center gap-1 px-2 text-center">
                <span class="absolute top-1 left-1 text-[9.5px] font-bold bg-slate-900/75 text-white px-1.5 py-0.2 rounded">${idx + 1}</span>
                <span class="text-lg leading-none">🏛️</span>
                <span class="text-[10.5px] font-bold text-amber-950 leading-tight">Скан онлайн</span>
                <span class="text-[10px] font-semibold text-amber-700">Відкрити ↗</span>
              </div>
              <div class="text-[11px] font-semibold text-slate-800 leading-tight line-clamp-2">${escapeHtml(doc.title)}</div>
            `;
            docsStrip.appendChild(extLinkEl);
          } else {
            const refBtn = document.createElement("button");
            refBtn.type = "button";
            refBtn.className = "group w-[136px] flex-shrink-0 bg-white hover:bg-slate-50 rounded-xl border border-slate-200/90 hover:border-amber-400 p-1.5 text-left transition flex flex-col gap-1.5 shadow-sm";
            refBtn.title = doc.title;
            refBtn.innerHTML = `
              <div class="relative w-full h-[84px] rounded-lg bg-slate-100 border border-slate-200/90 flex flex-col items-center justify-center gap-1 px-2 text-center">
                <span class="absolute top-1 left-1 text-[9.5px] font-bold bg-slate-900/75 text-white px-1.5 py-0.2 rounded">${idx + 1}</span>
                <span class="text-lg leading-none">📜</span>
                <span class="text-[10.5px] font-bold text-slate-800 leading-tight">Архівний шифр</span>
                <span class="text-[10px] font-semibold text-slate-500">Див. опис ▾</span>
              </div>
              <div class="text-[11px] font-semibold text-slate-800 leading-tight line-clamp-2">${escapeHtml(doc.title)}</div>
            `;
            refBtn.addEventListener("click", () => {
              if (docsDetailList.classList.contains("hidden")) {
                docsDetailList.classList.remove("hidden");
                if (toggleDocsDetailBtn) {
                  toggleDocsDetailBtn.setAttribute("aria-expanded", "true");
                  toggleDocsDetailBtn.className = docsToggleExpandedClass;
                  toggleDocsDetailBtn.textContent = "📋 Сховати описи ▴";
                }
                if (docsHint) docsHint.classList.add("hidden");
              }
              const targetCard = document.getElementById(detailCardId);
              targetCard?.scrollIntoView({ behavior: "smooth", block: "nearest" });
            });
            docsStrip.appendChild(refBtn);
          }

          const extDetailCard = document.createElement("div");
          extDetailCard.id = detailCardId;
          extDetailCard.className = "bg-white rounded-xl p-2.5 border border-slate-200/80 space-y-1.5";
          extDetailCard.innerHTML = `
            <div class="flex items-start justify-between gap-2">
              <span class="text-xs font-semibold text-slate-800 leading-snug"><span class="text-slate-400 mr-1">#${idx + 1}</span>${escapeHtml(doc.title)}</span>
              ${doc.url
                ? `<a href="${escapeHtml(doc.url)}" target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer" class="text-[11px] font-semibold text-amber-800 hover:text-amber-950 whitespace-nowrap flex-shrink-0">↗ Відкрити скан</a>`
                : `<span class="text-[10.5px] font-semibold text-slate-600 bg-slate-100 border border-slate-200/80 px-1.5 py-0.5 rounded-md whitespace-nowrap flex-shrink-0">📜 Архівний шифр</span>`}
            </div>
            ${doc.desc ? `<p class="text-[11.5px] text-slate-600 leading-relaxed">${sanitizeHtml(doc.desc)}</p>` : ""}
            ${hasTech ? `<div class="pt-1.5 border-t border-slate-100 text-[11px] text-slate-600 leading-relaxed"><strong class="text-slate-700">🔬 Технічні деталі / зворот:</strong> ${sanitizeHtml(doc.techNotes)}</div>` : ""}
          `;
          docsDetailList.appendChild(extDetailCard);
          return;
        }

        const openDocLb = () => openLightbox(doc.img, doc.title, person.genRoman, doc.desc || ed.heroSubtitle, doc.techNotes);

        // Compact filmstrip card
        const thumbBtn = document.createElement("button");
        thumbBtn.type = "button";
        thumbBtn.className = "group w-[136px] flex-shrink-0 bg-white hover:bg-amber-50/50 rounded-xl border border-slate-200/90 hover:border-amber-400 p-1.5 text-left transition flex flex-col gap-1.5 shadow-sm";
        thumbBtn.title = doc.title;
        thumbBtn.innerHTML = `
          <div class="relative w-full h-[84px] rounded-lg bg-slate-100 overflow-hidden border border-slate-100 flex items-center justify-center">
            <img data-enc-src="${escapeHtml(doc.cleanPath)}" src="${TRANSPARENT_PIXEL}" alt="${escapeHtml(doc.title)}" class="w-full h-full object-cover object-top group-hover:scale-105 transition duration-200" loading="lazy" />
            <span class="absolute top-1 left-1 text-[9.5px] font-bold bg-slate-900/75 text-white px-1.5 py-0.2 rounded">${idx + 1}</span>
            ${(hasGroup || hasTech) ? `<span class="absolute bottom-1 right-1 text-[9.5px] font-bold bg-amber-500/95 text-slate-950 px-1 py-0.2 rounded shadow-sm">${hasGroup ? `👥 ${doc.photoLegend.length}` : "🔬"}</span>` : ""}
          </div>
          <div class="text-[11px] font-semibold text-slate-800 leading-tight line-clamp-2">${escapeHtml(doc.title)}</div>
        `;
        thumbBtn.addEventListener("click", openDocLb);
        docsStrip.appendChild(thumbBtn);

        // Detailed caption card (shown when user toggles "Описи ▾")
        const detailCard = document.createElement("div");
        detailCard.id = detailCardId;
        detailCard.className = "bg-white rounded-xl p-2.5 border border-slate-200/80 space-y-1.5";
        detailCard.innerHTML = `
          <div class="flex items-start justify-between gap-2">
            <span class="text-xs font-semibold text-slate-800 leading-snug"><span class="text-slate-400 mr-1">#${idx + 1}</span>${escapeHtml(doc.title)}</span>
            <button type="button" class="text-[11px] font-semibold text-amber-700 hover:text-amber-900 whitespace-nowrap flex-shrink-0">🔍 Збільшити</button>
          </div>
          ${doc.desc ? `<p class="text-[11.5px] text-slate-600 leading-relaxed">${sanitizeHtml(doc.desc)}</p>` : ""}
          ${hasGroup ? `<div class="text-[11px] font-semibold text-amber-800 bg-amber-50/90 border border-amber-200/70 rounded-lg px-2 py-1 cursor-pointer">👥 Поіменний опис на груповому фото (${doc.photoLegend.length}) →</div>` : ""}
          ${hasTech ? `<div class="pt-1.5 border-t border-slate-100 text-[11px] text-slate-600 leading-relaxed"><strong class="text-slate-700">🔬 Технічні деталі / зворот:</strong> ${sanitizeHtml(doc.techNotes)}</div>` : ""}
        `;
        detailCard.querySelector("button")?.addEventListener("click", (e) => { e.stopPropagation(); openDocLb(); });
        detailCard.addEventListener("click", (e) => {
          if (e.target.closest("a")) return;
          openDocLb();
        });
        docsDetailList.appendChild(detailCard);
      });

      hydrateEncryptedImages(docsStrip);
    } else {
      docsStripBox.classList.add("hidden");
    }
  }

  // 4. Structured Nuclear Family Rows (↑ Батьки / 💍 Шлюб / ↓ Діти / ↔ Рідні)
  const relatives = getConnectedRelatives(personId);
  const relBox = document.getElementById("sheetRelativesBox");
  const relList = document.getElementById("sheetRelativesList");
  if (relBox && relList) {
    relList.innerHTML = "";
    if (relatives.length > 0) {
      relBox.classList.remove("hidden");
      const groupDefs = [
        { key: "parents", label: "↑ Батьки" },
        { key: "spouse", label: "💍 Шлюб" },
        { key: "children", label: "↓ Діти" },
        { key: "siblings", label: "↔ Рідні" }
      ];
      groupDefs.forEach(gDef => {
        const items = relatives.filter(r => r.group === gDef.key);
        if (!items.length) return;
        const row = document.createElement("div");
        row.className = "flex items-start gap-2";
        const labelEl = document.createElement("span");
        labelEl.className = "w-[64px] flex-shrink-0 text-[11px] font-semibold text-slate-400 pt-1";
        labelEl.textContent = gDef.label;
        row.appendChild(labelEl);

        const chipsWrap = document.createElement("div");
        chipsWrap.className = "flex flex-wrap gap-1 flex-1 min-w-0";
        items.forEach(r => {
          const chip = document.createElement("button");
          chip.type = "button";
          chip.title = `${r.rel}: ${maskLivingDatesInText(r.person.name, r.person)}`;
          chip.className = "px-2 py-0.5 rounded-lg bg-white hover:bg-amber-50 hover:border-amber-300 border border-slate-200/90 text-xs font-semibold text-slate-800 flex items-center gap-1 transition shadow-sm";
          chip.innerHTML = `<span>${escapeHtml(maskLivingDatesInText(r.person.shortName, r.person))}</span>${r.isHyp ? '<span class="text-[10px] font-bold text-amber-700" title="Ймовірний зв\x27язок або переказ">~</span>' : ""}`;
          chip.addEventListener("click", () => {
            selectPerson(r.id, { center: true, openSheet: true });
          });
          chipsWrap.appendChild(chip);
        });
        row.appendChild(chipsWrap);
        relList.appendChild(row);
      });
    } else {
      relBox.classList.add("hidden");
    }
  }

  // 5. 4-Level Hierarchical Biography
  renderFormattedBiography(document.getElementById("sheetFacts"), person.facts, person);

  // 6. Collapsible Research Clues & Open Archival Questions
  const cluesBox = document.getElementById("sheetCluesBox");
  const cluesList = document.getElementById("sheetCluesList");
  const cluesSummaryLabel = document.getElementById("sheetCluesSummaryLabel");
  if (cluesBox && cluesList) {
    cluesList.innerHTML = "";
    const qs = person.questions || [];
    if (qs.length > 0) {
      cluesBox.classList.remove("hidden");
      cluesBox.open = false;
      if (cluesSummaryLabel) {
        cluesSummaryLabel.textContent = `Архівні орієнтири та напрями пошуку (${qs.length})`;
      }
      qs.forEach(q => {
        const li = document.createElement("li");
        li.textContent = maskLivingDatesInText(q, person);
        cluesList.appendChild(li);
      });
    } else {
      cluesBox.classList.add("hidden");
    }
  }

  if (options.openSheet) {
    openPersonSheet();
  }
  if (options.center) {
    centerOnPerson(personId, true);
  }
}

function openPersonSheet() {
  const sheet = document.getElementById("personSheet");
  const backdrop = document.getElementById("personSheetBackdrop");
  if (!sheet) return;

  sheet.classList.remove("translate-y-full", "md:translate-x-[470px]");
  if (backdrop && window.innerWidth < 768) {
    backdrop.classList.remove("hidden");
    requestAnimationFrame(() => backdrop.classList.remove("opacity-0"));
  }
}

function closePersonSheet() {
  const sheet = document.getElementById("personSheet");
  const backdrop = document.getElementById("personSheetBackdrop");
  if (!sheet) return;

  sheet.classList.add("translate-y-full", "md:translate-x-[470px]");
  if (backdrop) {
    backdrop.classList.add("opacity-0");
    setTimeout(() => backdrop.classList.add("hidden"), 200);
  }
}

// ==================== INTERACTIVE VISUAL TIMELINE ====================
function renderTimeline(eraFilter = "all") {
  currentEraFilter = eraFilter;
  const container = document.getElementById("timelineListContainer");
  if (!container) return;
  container.innerHTML = "";

  const events = TIMELINE_EVENTS.filter(ev => eraFilter === "all" || ev.era === eraFilter);

  events.forEach(ev => {
    const meta = BRANCH_META[ev.branch] || BRANCH_META.branch_1;
    const item = document.createElement("div");
    item.className = "relative group";
    const cleanEvImg = ev.img ? String(ev.img).split("?")[0] : "";

    item.innerHTML = `
      <div class="absolute -left-[31px] sm:-left-[39px] top-1.5 w-4 h-4 rounded-full border-2 border-white shadow-sm" style="background-color: ${sanitizeCssColor(meta.color)}"></div>

      <div class="bg-slate-50/80 hover:bg-white rounded-2xl p-4 sm:p-5 border border-slate-200/80 hover:border-slate-300 shadow-sm transition flex flex-col sm:flex-row gap-4 justify-between">
        <div class="space-y-1.5 flex-1">
          <div class="flex flex-wrap items-center gap-2">
            <span class="text-xs font-bold px-2.5 py-0.5 rounded-lg" style="background-color: ${sanitizeCssColor(meta.badgeBg)}; color: ${sanitizeCssColor(meta.badgeText)}">
              ${escapeHtml(ev.year)}
            </span>
            <span class="text-xs font-medium text-slate-500 flex items-center gap-1">
              📍 ${escapeHtml(ev.place)}
            </span>
          </div>
          <h3 class="text-base font-bold text-slate-900 pt-0.5">${escapeHtml(ev.title)}</h3>
          <p class="text-xs sm:text-sm text-slate-600 leading-relaxed">${sanitizeHtml(ev.desc)}</p>
          ${ev.personId ? `
            <div class="pt-2">
              <button type="button" data-jump-person="${escapeHtml(ev.personId)}" class="text-xs font-semibold text-amber-700 hover:text-amber-900 inline-flex items-center gap-1 bg-amber-50 hover:bg-amber-100 border border-amber-200/80 px-3 py-1.5 rounded-xl transition">
                <span>Показати на дереві роду</span>
                <span>→</span>
              </button>
            </div>
          ` : ''}
        </div>

        ${cleanEvImg ? `
          <div class="sm:w-48 md:w-52 flex-shrink-0 flex flex-col items-center justify-center">
            <div data-lb-src="${escapeHtml(cleanEvImg)}" data-lb-title="${escapeHtml(ev.title)}" data-lb-badge="${escapeHtml(ev.year + ' • ' + ev.place)}" data-lb-desc="${escapeHtml(ev.desc)}" class="w-full h-48 sm:h-40 bg-white rounded-xl border border-slate-200/90 p-1.5 flex items-center justify-center cursor-pointer hover:border-amber-400 hover:shadow-md transition relative overflow-hidden group/img shadow-sm" title="Натисніть, щоб відкрити у повному розмірі">
              <img data-enc-src="${escapeHtml(cleanEvImg)}" src="${TRANSPARENT_PIXEL}" alt="${escapeHtml(ev.title)}" class="max-w-full max-h-full object-contain rounded-lg group-hover/img:scale-[1.03] transition duration-200" loading="lazy" />
              <span class="absolute bottom-1.5 right-1.5 text-[10px] font-semibold bg-slate-900/75 text-white px-2 py-0.5 rounded-md opacity-90 group-hover/img:bg-amber-600 transition">🔍 Збільшити</span>
            </div>
          </div>
        ` : ''}
      </div>
    `;

    container.appendChild(item);
  });

  hydrateEncryptedImages(container);

  container.querySelectorAll("[data-jump-person]").forEach(btn => {
    btn.addEventListener("click", () => {
      const pid = btn.getAttribute("data-jump-person");
      switchTab("tree");
      setTimeout(() => {
        selectPerson(pid, { center: true, openSheet: true });
      }, 120);
    });
  });

  container.querySelectorAll("[data-lb-src]").forEach(img => {
    img.addEventListener("click", () => {
      openLightbox(
        img.getAttribute("data-lb-src"),
        img.getAttribute("data-lb-title"),
        img.getAttribute("data-lb-badge"),
        img.getAttribute("data-lb-desc")
      );
    });
  });
}

// ==================== INTERACTIVE LEAFLET MAP ====================
function getMapPopupOptions() {
  const mapEl = document.getElementById("familyLeafletMap");
  const viewportFallback = Math.max(240, (window.innerWidth || 320) - 40);
  const mapW = (mapEl && mapEl.clientWidth > 0) ? mapEl.clientWidth : viewportFallback;
  // Account for .leaflet-popup-content horizontal margins (44px) + breathing room inside narrow 320px screens
  const maxW = Math.max(155, Math.min(256, Math.floor(mapW - 76)));
  const minW = Math.min(145, maxW);
  return {
    maxWidth: maxW,
    minWidth: minW,
    autoPan: true,
    autoPanPaddingTopLeft: typeof L !== "undefined" ? L.point(10, 48) : [10, 48],
    autoPanPaddingBottomRight: typeof L !== "undefined" ? L.point(10, 14) : [10, 14],
    keepInView: false
  };
}

function ensureLeafletMapCreated() {
  if (leafletMap || typeof L === "undefined") return;
  const mapContainer = document.getElementById("familyLeafletMap");
  if (!mapContainer) return;

  leafletMap = L.map("familyLeafletMap", {
    zoomControl: true,
    scrollWheelZoom: true
  }).setView([52.2, 26.5], 5);

  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19,
    attribution: "&copy; OpenStreetMap contributors"
  }).addTo(leafletMap);

  leafletMap.on("popupopen", (e) => {
    const popup = e.popup;
    if (!popup) return;
    const opts = getMapPopupOptions();
    if (popup.options.maxWidth !== opts.maxWidth || popup.options.minWidth !== opts.minWidth) {
      popup.options.maxWidth = opts.maxWidth;
      popup.options.minWidth = opts.minWidth;
      popup.update();
    }
    const popupEl = popup.getElement();
    if (popupEl) {
      const scrollBox = popupEl.querySelector(".family-map-popup");
      if (scrollBox) {
        L.DomEvent.disableScrollPropagation(scrollBox);
      }
    }
  });

  let mapResizeTimer = null;
  window.addEventListener("resize", () => {
    if (!leafletMap) return;
    clearTimeout(mapResizeTimer);
    mapResizeTimer = setTimeout(() => {
      const mapView = document.getElementById("view-map");
      if (mapView && !mapView.classList.contains("hidden")) {
        leafletMap.invalidateSize();
      }
    }, 150);
  });
}

function initOrUpdateMap(branchFilter = "all", options = { focusRegion: "europe" }) {
  currentMapBranch = branchFilter;
  const listEl = document.getElementById("mapLocationsList");
  if (!listEl) return;
  listEl.innerHTML = "";

  ensureLeafletMapCreated();

  const filtered = MAP_LOCATIONS.filter(loc => {
    if (branchFilter === "all") return true;
    if (branchFilter === "city_focus") return Boolean(loc.isCityDetail);
    return loc.branch === branchFilter;
  });

  if (leafletMap && typeof L !== "undefined") {
    Object.values(leafletMarkers).forEach(m => leafletMap.removeLayer(m));
    leafletMarkers = {};
    leafletRouteLines.forEach(l => leafletMap.removeLayer(l));
    leafletRouteLines = [];
  }

  if (leafletMap && typeof L !== "undefined" && showMigrationRoutes && branchFilter !== "city_focus") {
    MIGRATION_ROUTES.filter(r => branchFilter === "all" || r.branch === branchFilter).forEach(route => {
      const poly = L.polyline(route.points, {
        color: sanitizeCssColor(route.color),
        weight: 3.5,
        opacity: 0.82,
        dashArray: "8, 6"
      }).addTo(leafletMap);
      poly.bindPopup(`<div class="family-map-popup"><strong style="font-size:12px;color:#0f172a;">${escapeHtml(route.label)}</strong></div>`, getMapPopupOptions());
      leafletRouteLines.push(poly);
    });
  }

  const boundsEurope = [];
  const boundsCity = [];
  const boundsAll = [];

  filtered.forEach(loc => {
    boundsAll.push(loc.coords);
    if (loc.isCityDetail) {
      boundsCity.push(loc.coords);
    }
    if (!loc.isAustralia && !loc.isDistantEast) {
      boundsEurope.push(loc.coords);
    }

    if (leafletMap && typeof L !== "undefined") {
      const safeLocColor = sanitizeCssColor(loc.color);
      const marker = L.circleMarker(loc.coords, {
        radius: 9,
        fillColor: safeLocColor,
        color: "#ffffff",
        weight: 2.5,
        opacity: 1,
        fillOpacity: 0.95
      }).addTo(leafletMap);

      const popupHtml = `
        <div class="family-map-popup">
          <div style="font-size:10px;font-weight:700;text-transform:uppercase;color:${safeLocColor};line-height:1.3;">${escapeHtml(loc.badge)} • ${escapeHtml(loc.period)}</div>
          <div style="font-size:12.5px;font-weight:700;color:#0f172a;margin-top:3px;line-height:1.3;">${escapeHtml(loc.title)}</div>
          <p style="font-size:11.5px;color:#475569;margin:5px 0 0;line-height:1.45;">${sanitizeHtml(loc.desc)}</p>
        </div>
      `;
      marker.bindPopup(popupHtml, getMapPopupOptions());
      leafletMarkers[loc.id] = marker;
    }

    const card = document.createElement("div");
    card.setAttribute("data-map-loc-card", loc.id);
    card.className = "p-3.5 rounded-2xl border border-slate-200/80 bg-slate-50/70 hover:bg-white hover:border-amber-400 cursor-pointer transition shadow-sm";
    card.innerHTML = `
      <div class="flex items-center justify-between gap-2">
        <span class="text-[10.5px] font-bold px-2 py-0.5 rounded-md text-white" style="background-color: ${sanitizeCssColor(loc.color)}">${escapeHtml(loc.badge)}</span>
        <span class="text-[11px] font-semibold text-slate-400">${escapeHtml(loc.period)}</span>
      </div>
      <h4 class="font-bold text-xs sm:text-sm text-slate-900 mt-1.5">${escapeHtml(loc.title)}</h4>
      <p class="text-xs text-slate-600 mt-1 leading-relaxed">${sanitizeHtml(loc.desc)}</p>
      ${loc.personId ? `
        <div class="mt-2 pt-2 border-t border-slate-200/60 flex items-center justify-between">
          <span class="text-[11px] font-medium text-sky-700">Натисніть картку, щоб наблизити на карті</span>
          <button type="button" data-map-jump-person="${escapeHtml(loc.personId)}" class="text-[11px] font-bold text-amber-700 hover:text-amber-900 underline">
            У дереві →
          </button>
        </div>
      ` : ''}
    `;

    card.addEventListener("click", (e) => {
      if (e.target.closest("[data-map-jump-person]")) return;
      focusMapOnLocation(loc.id);
    });

    listEl.appendChild(card);
  });

  listEl.querySelectorAll("[data-map-jump-person]").forEach(btn => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      const pid = btn.getAttribute("data-map-jump-person");
      switchTab("tree");
      setTimeout(() => {
        selectPerson(pid, { center: true, openSheet: true });
      }, 120);
    });
  });

  if (leafletMap) {
    setTimeout(() => {
      leafletMap.invalidateSize();
      const isCityFocus = options.focusRegion === "city_focus" || branchFilter === "city_focus";
      const targetBounds = isCityFocus && boundsCity.length > 0
        ? boundsCity
        : ((options.focusRegion === "europe" && boundsEurope.length > 0) ? boundsEurope : boundsAll);
      if (targetBounds.length === 1) {
        leafletMap.setView(targetBounds[0], isCityFocus ? 14 : 8);
      } else if (targetBounds.length > 1) {
        leafletMap.fitBounds(targetBounds, { padding: [36, 36], maxZoom: isCityFocus ? 13 : 8 });
      }
    }, 100);
  }
}

function focusMapOnLocation(locId) {
  const loc = MAP_LOCATIONS.find(l => l.id === locId);
  if (!loc) return;

  ensureLeafletMapCreated();
  if (!leafletMap) return;

  setTimeout(() => {
    leafletMap.invalidateSize();
    const zoomLvl = loc.isAustralia ? 6 : (loc.isCityDetail ? 15 : 8);
    leafletMap.flyTo(loc.coords, zoomLvl, { duration: 0.85 });
    const marker = leafletMarkers[locId];
    if (marker) {
      setTimeout(() => marker.openPopup(), 450);
    }
  }, 120);

  const cardEl = document.querySelector(`[data-map-loc-card="${locId}"]`);
  if (cardEl) {
    document.querySelectorAll("[data-map-loc-card]").forEach(c => c.classList.remove("ring-2", "ring-amber-500", "bg-white"));
    cardEl.classList.add("ring-2", "ring-amber-500", "bg-white");
    cardEl.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }
}

// ==================== ARCHIVE GALLERY & ZOOMABLE LIGHTBOX ====================
function findPhotoDetails(imgSrc, fallbackPerson = null) {
  const cleanSrc = String(imgSrc || "").split("?")[0];
  if (!cleanSrc) return { photoLegend: [], techNotes: "", desc: "", title: "" };

  const galMatch = ARCHIVE_GALLERY_ITEMS.find(item => String(item.img || "").split("?")[0] === cleanSrc);
  const extraMatch = fallbackPerson && Array.isArray(fallbackPerson.extraDocs)
    ? fallbackPerson.extraDocs.find(e => String(e.img || "").split("?")[0] === cleanSrc)
    : null;
  const isFallbackMainDoc = fallbackPerson && String(fallbackPerson.docImage || "").split("?")[0] === cleanSrc;

  if (galMatch) {
    return {
      photoLegend: galMatch.photoLegend || (isFallbackMainDoc ? (fallbackPerson.photoLegend || []) : []),
      techNotes: (extraMatch && extraMatch.techNotes !== undefined)
        ? extraMatch.techNotes
        : (isFallbackMainDoc && fallbackPerson.docTechNotes !== undefined
          ? fallbackPerson.docTechNotes
          : (galMatch.techNotes || "")),
      desc: (extraMatch && extraMatch.desc) || (isFallbackMainDoc && fallbackPerson.docDesc) || galMatch.desc || "",
      badge: galMatch.badge || "",
      title: (extraMatch && extraMatch.title) || (isFallbackMainDoc && fallbackPerson.docTitle) || galMatch.title || ""
    };
  }

  if (extraMatch) {
    return {
      photoLegend: extraMatch.photoLegend || [],
      techNotes: extraMatch.techNotes || "",
      desc: extraMatch.desc || "",
      badge: fallbackPerson?.generation || "",
      title: extraMatch.title || ""
    };
  }

  if (isFallbackMainDoc) {
    return {
      photoLegend: fallbackPerson.photoLegend || [],
      techNotes: fallbackPerson.docTechNotes || fallbackPerson.techNotes || "",
      desc: fallbackPerson.docDesc || "",
      badge: fallbackPerson.generation || "",
      title: fallbackPerson.docTitle || ""
    };
  }

  const personMatch = Object.values(PEOPLE_DATA).find(p => String(p.docImage || "").split("?")[0] === cleanSrc);
  if (personMatch) {
    return {
      photoLegend: personMatch.photoLegend || [],
      techNotes: personMatch.docTechNotes || personMatch.techNotes || "",
      desc: personMatch.docDesc || "",
      badge: personMatch.generation || "",
      title: personMatch.docTitle || ""
    };
  }

  return {
    photoLegend: [],
    techNotes: "",
    desc: "",
    title: ""
  };
}

function renderArchiveGallery(categoryFilter = "all") {
  const grid = document.getElementById("archiveGalleryGrid");
  if (!grid) return;
  grid.innerHTML = "";

  const items = ARCHIVE_GALLERY_ITEMS.filter(item => {
    if (categoryFilter === "all") return true;
    if (categoryFilter === "metrics") return item.category === "metrics" || Boolean(item.isMetric);
    return item.category === categoryFilter;
  });
  items.forEach(item => {
    const card = document.createElement("div");
    card.className = "group bg-slate-50/80 hover:bg-white rounded-2xl border border-slate-200/90 hover:border-amber-400 overflow-hidden shadow-sm hover:shadow-md transition cursor-pointer flex flex-col justify-between";

    const hasGroupLegend = item.photoLegend && item.photoLegend.length > 0;
    const hintHtml = hasGroupLegend
      ? `<div class="mt-2.5 text-[11px] font-semibold text-amber-800 bg-amber-50/90 border border-amber-200/70 rounded-lg px-2.5 py-1.5 flex items-center justify-between">
           <span>👥 Натисніть, щоб збільшити й побачити хто де стоїть (${item.photoLegend.length})</span>
           <span>🔍 →</span>
         </div>`
      : "";

    const cleanImg = String(item.img || "").split("?")[0];

    card.innerHTML = `
      <div>
        <div class="h-52 bg-slate-900 flex items-center justify-center p-2 overflow-hidden relative">
          <img data-enc-src="${escapeHtml(cleanImg)}" src="${TRANSPARENT_PIXEL}" alt="${escapeHtml(item.title)}" class="max-h-full max-w-full object-contain group-hover:scale-105 transition duration-300" loading="lazy" />
          <span class="absolute top-2.5 left-2.5 text-[10px] font-bold uppercase tracking-wider bg-amber-500 text-slate-950 px-2 py-0.5 rounded-md shadow">${escapeHtml(item.badge)}</span>
          <span class="absolute bottom-2 right-2 text-[11px] font-semibold bg-slate-900/80 text-white px-2.5 py-1 rounded-lg opacity-90 group-hover:bg-amber-600 transition">🔍 Збільшити</span>
        </div>
        <div class="p-4">
          <h3 class="font-bold text-sm text-slate-900 leading-snug">${escapeHtml(item.title)}</h3>
          <p class="text-xs text-slate-600 mt-1.5 leading-relaxed">${sanitizeHtml(item.desc)}</p>
          ${hintHtml}
        </div>
      </div>
    `;
    card.addEventListener("click", () => {
      openLightbox(item.img, item.title, item.badge, item.desc);
    });
    grid.appendChild(card);
  });

  hydrateEncryptedImages(grid);
}

function openLightbox(imgSrc, title, badge, caption, explicitTechNotes = "") {
  const modal = document.getElementById("docLightboxModal");
  const imgEl = document.getElementById("lightboxImg");
  const captionEl = document.getElementById("lightboxCaption");
  if (!modal || !imgEl || !imgSrc) return;

  setEncryptedImgSrc(imgEl, imgSrc);

  const details = findPhotoDetails(imgSrc, PEOPLE_DATA[currentPersonId]);
  const rawBadge = details.badge || badge || "Архів";
  const shortBadge = rawBadge.includes("•") ? rawBadge.split("•")[0].trim() : rawBadge;

  document.getElementById("lightboxTitle").textContent = title || details.title || "Архівний документ роду";
  document.getElementById("lightboxBadge").textContent = shortBadge;

  if (captionEl) {
    captionEl.classList.remove("hidden");
    const legendItems = details.photoLegend || [];
    const techNotes = explicitTechNotes || details.techNotes || "";
    const mainDesc = caption || details.desc || "";

    let html = "";
    if (legendItems.length > 0) {
      html += `
        <div>
          <div class="text-[11px] font-bold uppercase tracking-wider text-amber-400 mb-1.5 flex items-center justify-between gap-2">
            <span>👥 Хто де стоїть і ким доводиться (збільшуйте фото пальцем або коліщатком):</span>
          </div>
          <ul class="grid grid-cols-1 md:grid-cols-2 gap-1.5 text-xs text-slate-100 leading-snug">
            ${legendItems.map(item => `<li class="bg-slate-800/90 border border-slate-700/80 rounded-xl px-2.5 py-1.5">${sanitizeHtml(item)}</li>`).join("")}
          </ul>
        </div>
      `;
      if (mainDesc) {
        html += `<p class="text-[11.5px] text-slate-300 leading-relaxed pt-1">${sanitizeHtml(mainDesc)}</p>`;
      }
    } else if (mainDesc) {
      html += `<p class="text-xs text-slate-200 leading-relaxed">${sanitizeHtml(mainDesc)}</p>`;
    }

    if (techNotes) {
      html += `
        <div class="pt-2 border-t border-dashed border-slate-700/90 text-[11px] text-slate-400 leading-relaxed">
          <strong class="text-slate-300">🔬 Технічні деталі фото та написи на звороті:</strong> ${sanitizeHtml(techNotes)}
        </div>
      `;
    }

    captionEl.innerHTML = html;
  }

  modal.classList.remove("hidden");

  if (lightboxPanzoom) {
    lightboxPanzoom.reset();
  } else if (typeof Panzoom !== "undefined") {
    lightboxPanzoom = Panzoom(imgEl, {
      maxScale: 4,
      minScale: 0.8,
      contain: false
    });
    document.getElementById("lightboxViewport")?.addEventListener("wheel", lightboxPanzoom.zoomWithWheel);
  }
}

function closeLightbox() {
  const modal = document.getElementById("docLightboxModal");
  if (modal) modal.classList.add("hidden");
}

// ==================== ORAL LEGEND & RESEARCH DIRECTIONS ====================
function renderMysteryAndDirections() {
  const stepsGrid = document.getElementById("legendStepsGrid");
  if (stepsGrid) {
    stepsGrid.innerHTML = "";
    ORAL_LEGEND_STEPS.forEach(s => {
      const card = document.createElement("div");
      card.className = "bg-amber-50/60 border border-amber-200/80 rounded-2xl p-4";
      card.innerHTML = `
        <div class="text-[11px] font-bold uppercase text-amber-800">${escapeHtml(s.step)}</div>
        <div class="font-bold text-sm sm:text-base text-slate-900 mt-1">${escapeHtml(s.title)}</div>
        <p class="text-xs text-slate-600 mt-1.5 leading-relaxed">${sanitizeHtml(s.desc)}</p>
      `;
      stepsGrid.appendChild(card);
    });
  }

  const candGrid = document.getElementById("legendCandidatesGrid");
  if (candGrid) {
    candGrid.innerHTML = "";
    ARCHIVE_CANDIDATES.forEach(c => {
      const card = document.createElement("div");
      card.className = "border border-slate-200/90 rounded-2xl p-4 bg-slate-50/60";
      card.innerHTML = `
        <div class="flex items-center justify-between gap-2">
          <span class="text-[11px] font-bold px-2 py-0.5 rounded-md bg-amber-100 text-amber-900">${escapeHtml(c.badge)}</span>
          <span class="text-xs font-semibold text-slate-400">${escapeHtml(c.years)}</span>
        </div>
        <h4 class="font-bold text-sm sm:text-base text-slate-900 mt-1.5">${escapeHtml(c.name)}</h4>
        <p class="text-xs text-slate-600 mt-1 leading-relaxed">${sanitizeHtml(c.desc)}</p>
      `;
      candGrid.appendChild(card);
    });
  }

  const dirContainer = document.getElementById("researchDirectionsContainer");
  if (dirContainer && typeof RESEARCH_DIRECTIONS !== "undefined") {
    dirContainer.innerHTML = "";
    RESEARCH_DIRECTIONS.forEach(d => {
      const box = document.createElement("div");
      box.className = "bg-slate-50/80 border border-slate-200/90 rounded-2xl p-4 space-y-1.5";
      box.innerHTML = `
        <span class="text-[10.5px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-md bg-sky-100 text-sky-900 inline-block">${escapeHtml(d.badge)}</span>
        <h4 class="font-bold text-sm text-slate-900 pt-0.5">${escapeHtml(d.title)}</h4>
        <p class="text-xs text-slate-600 leading-relaxed">${sanitizeHtml(d.desc)}</p>
      `;
      dirContainer.appendChild(box);
    });
  }
}

// ==================== TAB NAVIGATION ====================
function switchTab(tabName) {
  currentTab = tabName;
  const views = ["tree", "timeline", "map", "archive", "mystery"];

  views.forEach(v => {
    const section = document.getElementById(`view-${v}`);
    if (!section) return;
    if (v === tabName) {
      section.classList.remove("hidden");
    } else {
      section.classList.add("hidden");
    }
  });

  document.querySelectorAll(".nav-tab-btn").forEach(btn => {
    const t = btn.getAttribute("data-nav-tab");
    if (t === tabName) {
      btn.className = "nav-tab-btn px-3 py-1.5 rounded-lg text-xs font-semibold bg-white text-slate-900 shadow-sm transition flex items-center gap-1.5";
    } else {
      btn.className = "nav-tab-btn px-3 py-1.5 rounded-lg text-xs font-medium text-slate-600 hover:text-slate-900 transition flex items-center gap-1.5";
    }
  });

  document.querySelectorAll(".nav-tab-mobile").forEach(btn => {
    const t = btn.getAttribute("data-nav-tab");
    if (t === tabName) {
      btn.className = "nav-tab-mobile flex flex-col items-center justify-center py-1 px-2.5 rounded-xl text-amber-600 font-semibold transition";
    } else {
      btn.className = "nav-tab-mobile flex flex-col items-center justify-center py-1 px-2.5 rounded-xl text-slate-500 font-medium transition";
    }
  });

  if (tabName === "map") {
    initOrUpdateMap(currentMapBranch, { focusRegion: "europe" });
  } else if (tabName === "tree") {
    requestAnimationFrame(() => {
      if (!currentPersonId) fitTreeToFilter(currentBranchFilter, false);
    });
  }
}

// ==================== NON-EXTRACTABLE CRYPTOKEY STORAGE (INDEXEDDB) ====================
const KEY_DB_NAME = "family_archive_keystore_v4";
const KEY_STORE_NAME = "keys";
const KEY_RECORD_ID = "active_aes_key";
const KEY_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const IDLE_LOCK_MS = 30 * 60 * 1000;
const IDLE_LOCK_FLAG = "family_archive_idle_locked";
let failedUnlockAttempts = 0;
let idleLockTimerId = null;
let lastActivityTs = Date.now();
let idleHandlersAttached = false;

function openKeyDatabase() {
  return new Promise((resolve, reject) => {
    if (!window.indexedDB) {
      reject(new Error("IndexedDB unavailable"));
      return;
    }
    const req = window.indexedDB.open(KEY_DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(KEY_STORE_NAME)) {
        db.createObjectStore(KEY_STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function saveCryptoKeyToIndexedDB(keys, bundle) {
  try {
    const db = await openKeyDatabase();
    const putRecord = (record) => new Promise((resolve, reject) => {
      const tx = db.transaction(KEY_STORE_NAME, "readwrite");
      tx.objectStore(KEY_STORE_NAME).put(record, KEY_RECORD_ID);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    const baseRecord = {
      bundleKey: keys.bundleKey,
      mediaKey: keys.mediaKey,
      salt: bundle.salt,
      bundleSalt: bundle.bundleSalt,
      expiresAt: Date.now() + KEY_TTL_MS
    };
    try {
      await putRecord({ hkdfKey: keys.hkdfKey, ...baseRecord });
    } catch (cloneErr) {
      // Fallback for browsers that disallow structured cloning of HKDF CryptoKey
      await putRecord(baseRecord);
    }
    db.close();
  } catch (e) {}
}

async function loadCryptoKeyFromIndexedDB(bundle) {
  try {
    const db = await openKeyDatabase();
    const record = await new Promise((resolve, reject) => {
      const tx = db.transaction(KEY_STORE_NAME, "readonly");
      const getReq = tx.objectStore(KEY_STORE_NAME).get(KEY_RECORD_ID);
      getReq.onsuccess = () => resolve(getReq.result || null);
      getReq.onerror = () => reject(getReq.error);
    });
    db.close();
    if (record && record.salt === bundle.salt) {
      if (!record.expiresAt || record.expiresAt <= Date.now()) {
        await clearStoredCryptoKey();
        return null;
      }
      if (record.bundleSalt === bundle.bundleSalt && record.bundleKey && record.mediaKey) {
        return { bundleKey: record.bundleKey, mediaKey: record.mediaKey };
      }
      if (record.hkdfKey && record.mediaKey && bundle.bundleSalt) {
        const freshBundleKey = await deriveHkdfAesKey(
          record.hkdfKey,
          base64ToBytes(bundle.bundleSalt),
          ARCHIVE_BUNDLE_KEY_INFO
        );
        return { bundleKey: freshBundleKey, mediaKey: record.mediaKey };
      }
    }
  } catch (e) {}
  return null;
}

async function clearStoredCryptoKey() {
  try {
    localStorage.removeItem("family_archive_session_v2");
    sessionStorage.clear();
  } catch (e) {}
  try {
    const db = await openKeyDatabase();
    await new Promise((resolve) => {
      const tx = db.transaction(KEY_STORE_NAME, "readwrite");
      tx.objectStore(KEY_STORE_NAME).delete(KEY_RECORD_ID);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
    db.close();
  } catch (e) {}
}

// ==================== INITIALIZATION & AES-256-GCM FAMILY ACCESS GATE ====================
let portalInitialized = false;
let unlockInProgress = false;

async function deriveHkdfAesKey(hkdfKey, saltBytes, infoStr) {
  return window.crypto.subtle.deriveKey(
    {
      name: "HKDF",
      hash: "SHA-256",
      salt: saltBytes,
      info: new TextEncoder().encode(infoStr)
    },
    hkdfKey,
    { name: "AES-GCM", length: 256 },
    false,
    ["decrypt"]
  );
}

async function deriveArchiveKeysFromPassphrase(passphrase, bundle) {
  const epochSalt = base64ToBytes(bundle.salt);
  const bundleSalt = base64ToBytes(bundle.bundleSalt);
  const keyMaterial = await window.crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(passphrase),
    { name: "PBKDF2" },
    false,
    ["deriveBits"]
  );

  const masterBits = await window.crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      salt: epochSalt,
      iterations: bundle.iter || 600000,
      hash: "SHA-256"
    },
    keyMaterial,
    256
  );

  let hkdfKey;
  try {
    hkdfKey = await window.crypto.subtle.importKey(
      "raw",
      masterBits,
      "HKDF",
      false,
      ["deriveKey"]
    );
  } finally {
    new Uint8Array(masterBits).fill(0);
  }

  const bundleKey = await deriveHkdfAesKey(hkdfKey, bundleSalt, ARCHIVE_BUNDLE_KEY_INFO);
  const mediaKey = await deriveHkdfAesKey(hkdfKey, epochSalt, ARCHIVE_MEDIA_KEY_INFO);
  return { hkdfKey, bundleKey, mediaKey };
}

async function decryptBundleWithKeys(bundleKey, mediaKey, bundle) {
  if (!bundle || bundle.v !== 4 || !bundle.bundleSalt) return false;
  const iv = base64ToBytes(bundle.iv);
  const ciphertext = base64ToBytes(bundle.ct);
  const additionalData = new TextEncoder().encode(ARCHIVE_BUNDLE_AAD);
  const decryptedBuffer = await window.crypto.subtle.decrypt(
    { name: "AES-GCM", iv, additionalData },
    bundleKey,
    ciphertext
  );
  const jsonText = new TextDecoder("utf-8").decode(decryptedBuffer);
  const parsedData = JSON.parse(jsonText);
  if (!parsedData || typeof parsedData !== "object" || Array.isArray(parsedData)) {
    throw new Error("Invalid bundle payload");
  }
  ALLOWED_BUNDLE_KEYS.forEach(k => {
    if (Object.prototype.hasOwnProperty.call(parsedData, k)) {
      window[k] = parsedData[k];
    }
  });
  activeCryptoKey = mediaKey;
  return typeof window.PEOPLE_DATA !== "undefined";
}

function applyPortalUiTexts() {
  const ui = window.PORTAL_UI_TEXTS;
  if (ui) {
    if (ui.pageTitle) document.title = ui.pageTitle;
    const mapText = {
      headerSurnamesSub: ui.headerSurnamesSub,
      headerGenSub: ui.headerGenSub,
      navMysteryLabel: ui.navMysteryLabel,
      branchLabelAll: ui.branchAll,
      branchLabelDirect: ui.branchDirect,
      branchLabel1: ui.branch1,
      branchLabel2: ui.branch2,
      branchLabel3: ui.branch3,
      timelineSubtitle: ui.timelineSubtitle,
      eraBtnEmpire: ui.eraEmpire,
      eraBtnPostwar: ui.eraPostwar,
      eraBtnModern: ui.eraModern,
      mapGeoBadge: ui.mapGeoBadge,
      mapMainTitle: ui.mapTitle,
      mapFocusCityBtn: ui.mapBtnCity,
      mapFocusEastBtn: ui.mapBtnEast,
      mapFocusOceaniaBtn: ui.mapBtnOceania,
      mapBranchBtnCity: ui.mapBranchCity,
      mapBranchBtn1: ui.mapBranch1,
      mapBranchBtn2: ui.mapBranch2,
      mapBranchBtn3: ui.mapBranch3,
      galBtnCol1: ui.galCol1,
      galBtnCol2: ui.galCol2,
      galBtnCol3: ui.galCol3,
      mysteryMainTitle: ui.mysteryMainTitle,
      mysteryMainSubtitle: ui.mysteryMainSubtitle,
      mysteryCandTitle: ui.mysteryCandTitle,
      mysteryDirSubtitle: ui.mysteryDirSubtitle
    };
    Object.entries(mapText).forEach(([id, val]) => {
      const el = document.getElementById(id);
      if (el && val) el.textContent = val;
    });
    const altBox = document.getElementById("mapAlternatingNamesBox");
    if (altBox && ui.mapAlternatingNamesHtml) {
      altBox.innerHTML = sanitizeHtml(ui.mapAlternatingNamesHtml);
    }
  }

  const archiveItems = window.ARCHIVE_GALLERY_ITEMS || [];
  const metricCount = archiveItems.filter(i => i.category === "metrics" || i.isMetric).length;
  const timelineCount = (window.TIMELINE_EVENTS || []).length;
  const mapLocCount = (window.MAP_LOCATIONS || []).length;
  const dynamicCounts = {
    navArchiveLabel: `Документи (${archiveItems.length})`,
    galBtnAll: `Усі (${archiveItems.length})`,
    galBtnMetrics: `📜 Метричні книги (${metricCount})`,
    eraBtnAll: `Усі епохи (${timelineCount})`,
    mapBranchBtnAll: `Усі лінії (${mapLocCount})`
  };
  Object.entries(dynamicCounts).forEach(([id, val]) => {
    const el = document.getElementById(id);
    if (el) el.textContent = val;
  });
}

function performIdleLock() {
  if (idleLockTimerId) {
    clearTimeout(idleLockTimerId);
    idleLockTimerId = null;
  }
  try { sessionStorage.setItem(IDLE_LOCK_FLAG, "1"); } catch (e) {}
  decryptedBlobUrlCache.forEach(url => {
    try { URL.revokeObjectURL(url); } catch (e) {}
  });
  decryptedBlobUrlCache.clear();
  activeCryptoKey = null;
  window.location.reload();
}

function initIdleAutoLock() {
  const resetTimer = () => {
    if (idleLockTimerId) clearTimeout(idleLockTimerId);
    idleLockTimerId = setTimeout(performIdleLock, IDLE_LOCK_MS);
  };

  lastActivityTs = Date.now();
  resetTimer();

  if (idleHandlersAttached) return;
  idleHandlersAttached = true;

  const onActivity = () => {
    const now = Date.now();
    if (now - lastActivityTs < 5000) return;
    lastActivityTs = now;
    resetTimer();
  };

  ["pointerdown", "keydown", "wheel", "touchstart"].forEach(evt => {
    window.addEventListener(evt, onActivity, { passive: true });
  });

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") {
      if (Date.now() - lastActivityTs >= IDLE_LOCK_MS) {
        performIdleLock();
      } else {
        resetTimer();
      }
    }
  });
}

function completePortalInitialization() {
  const gate = document.getElementById("familyAccessGate");
  if (gate) {
    gate.classList.add("hidden");
  }

  portalInitialized = true;
  unlockInProgress = false;

  applyPortalUiTexts();

  const quickSelect = document.getElementById("quickPersonSelect");
  if (quickSelect) {
    Object.values(PEOPLE_DATA)
      .sort((a, b) => a.gen - b.gen)
      .forEach(p => {
        const opt = document.createElement("option");
        opt.value = p.id;
        opt.textContent = `${p.genRoman.replace(" покоління", " пок.")} • ${maskLivingDatesInText(p.shortName, p)}`;
        quickSelect.appendChild(opt);
      });

    quickSelect.addEventListener("change", () => {
      const val = quickSelect.value;
      if (val) {
        if (currentTab !== "tree") switchTab("tree");
        selectPerson(val, { center: true, openSheet: true });
      }
    });
  }

  initInteractiveTree();
  renderTimeline("all");
  renderArchiveGallery("all");
  renderMysteryAndDirections();
  initIdleAutoLock();
}

async function unlockWithPassphrase(rawPassphrase, rememberDevice = false) {
  if (portalInitialized || unlockInProgress) return false;
  const cleaned = String(rawPassphrase || "").trim();
  const bundle = window.ENCRYPTED_FAMILY_ARCHIVE;
  if (!cleaned || !bundle || !bundle.ct || !window.crypto || !window.crypto.subtle) {
    return false;
  }

  unlockInProgress = true;
  try {
    const keys = await deriveArchiveKeysFromPassphrase(cleaned, bundle);
    const ok = await decryptBundleWithKeys(keys.bundleKey, keys.mediaKey, bundle);
    if (!ok) {
      unlockInProgress = false;
      return false;
    }
    try { sessionStorage.removeItem(IDLE_LOCK_FLAG); } catch (e) {}
    failedUnlockAttempts = 0;
    if (rememberDevice) {
      await saveCryptoKeyToIndexedDB(keys, bundle);
    } else {
      await clearStoredCryptoKey();
    }
    completePortalInitialization();
    return true;
  } catch (err) {
    unlockInProgress = false;
    return false;
  }
}

async function lockAndExitArchive() {
  if (idleLockTimerId) {
    clearTimeout(idleLockTimerId);
    idleLockTimerId = null;
  }
  await clearStoredCryptoKey();
  decryptedBlobUrlCache.forEach(url => {
    try { URL.revokeObjectURL(url); } catch (e) {}
  });
  decryptedBlobUrlCache.clear();
  activeCryptoKey = null;
  window.location.reload();
}

window.addEventListener("DOMContentLoaded", async () => {
  // Always remove legacy base64 PIN from localStorage and obsolete v3 keystore DB
  try { localStorage.removeItem("family_archive_session_v2"); } catch (e) {}
  try { window.indexedDB?.deleteDatabase("family_archive_keystore_v3"); } catch (e) {}

  if (typeof lucide !== "undefined") {
    try { lucide.createIcons(); } catch (e) {}
  }

  const form = document.getElementById("familyAccessForm");
  const input = document.getElementById("familyAccessInput");
  const rememberCheckbox = document.getElementById("familyRememberDevice");
  const errEl = document.getElementById("familyAccessError");
  const submitBtn = document.getElementById("familyAccessSubmitBtn");

  input?.addEventListener("input", () => {
    errEl?.classList.add("hidden");
  });

  form?.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (unlockInProgress) return;
    errEl?.classList.add("hidden");
    const val = input?.value || "";
    const remember = Boolean(rememberCheckbox?.checked);

    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.textContent = "Розшифрування архіву...";
    }

    const ok = await unlockWithPassphrase(val, remember);
    if (ok) {
      if (input) input.value = "";
      input?.blur();
      return;
    }

    // Rate-limit exponential backoff delay on failed attempt (1.5s .. 15s)
    failedUnlockAttempts += 1;
    const delayMs = Math.min(1500 * Math.pow(2, failedUnlockAttempts - 1), 15000);
    await new Promise(r => setTimeout(r, delayMs));
    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.textContent = "Відкрити родинний архів →";
    }
    errEl?.classList.remove("hidden");
    if (input) {
      input.value = "";
      input.focus();
    }
  });

  document.getElementById("lockArchiveBtn")?.addEventListener("click", lockAndExitArchive);

  // Tab Listeners
  document.querySelectorAll("[data-nav-tab]").forEach(btn => {
    btn.addEventListener("click", () => {
      switchTab(btn.getAttribute("data-nav-tab"));
    });
  });

  // Branch Filter Pills on Tree Canvas
  document.querySelectorAll("[data-branch-filter]").forEach(btn => {
    btn.addEventListener("click", () => {
      currentBranchFilter = btn.getAttribute("data-branch-filter");
      document.querySelectorAll("[data-branch-filter]").forEach(b => {
        if (b.getAttribute("data-branch-filter") === currentBranchFilter) {
          b.className = "branch-pill px-3 py-1.5 rounded-xl text-xs font-semibold bg-slate-900 text-white shadow-sm whitespace-nowrap transition flex items-center gap-1.5";
        } else {
          b.className = "branch-pill px-3 py-1.5 rounded-xl text-xs font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap transition flex items-center gap-1.5";
        }
      });
      renderTreeGraph();
      fitTreeToFilter(currentBranchFilter, true);
    });
  });

  updateCollateralToggleUi();
  document.getElementById("toggleCollateralBtn")?.addEventListener("click", () => {
    if (treeLayoutAnimFrame) {
      cancelAnimationFrame(treeLayoutAnimFrame);
      treeLayoutAnimFrame = null;
    }
    if (!coupleCollateralMap.size) rebuildCoupleCollateralMap();
    const allExpanded = coupleCollateralMap.size > 0 && expandedCollateralCouples.size >= coupleCollateralMap.size;
    if (allExpanded) {
      expandedCollateralCouples.clear();
      if (currentPersonId && PEOPLE_DATA[currentPersonId]?.isCollateral) {
        closePersonSheet();
      }
    } else {
      coupleCollateralMap.forEach((_, k) => expandedCollateralCouples.add(k));
    }
    refreshActiveTreeLayout();
    renderTreeGraph();
    fitTreeToFilter(currentBranchFilter, true);
  });

  // Person Sheet Controls
  document.getElementById("closePersonSheetBtn")?.addEventListener("click", closePersonSheet);
  document.getElementById("personSheetBackdrop")?.addEventListener("click", closePersonSheet);
  document.getElementById("personSheetGrabber")?.addEventListener("click", closePersonSheet);

  // Person Sheet -> Show on Map button
  document.getElementById("sheetShowOnMapBtn")?.addEventListener("click", () => {
    const p = PEOPLE_DATA[currentPersonId];
    if (!p || !p.mapLocId) return;
    closePersonSheet();
    switchTab("map");
    const locObj = (window.MAP_LOCATIONS || []).find(l => l.id === p.mapLocId);
    const needsWide = Boolean(locObj && (locObj.isAustralia || locObj.isDistantEast));
    initOrUpdateMap("all", { focusRegion: needsWide ? "all" : "europe" });
    focusMapOnLocation(p.mapLocId);
  });

  // Open Lightbox from Person Sheet Avatars
  document.getElementById("sheetPhoto")?.addEventListener("click", () => {
    const p = PEOPLE_DATA[currentPersonId];
    if (p && p.photo) {
      const ed = extractPersonEditorialMeta(p);
      openLightbox(p.photo, ed.cleanName, p.genRoman, ed.heroSubtitle);
    }
  });
  document.getElementById("sheetSecondPhoto")?.addEventListener("click", () => {
    const p = PEOPLE_DATA[currentPersonId];
    if (p && p.secondPhoto) {
      const ed = extractPersonEditorialMeta(p);
      openLightbox(p.secondPhoto, ed.cleanName, p.genRoman, ed.heroSubtitle);
    }
  });

  // Timeline Era Filter Pills
  document.querySelectorAll("[data-era-filter]").forEach(btn => {
    btn.addEventListener("click", () => {
      const era = btn.getAttribute("data-era-filter");
      document.querySelectorAll("[data-era-filter]").forEach(b => {
        if (b.getAttribute("data-era-filter") === era) {
          b.className = "era-pill px-3 py-1.5 rounded-xl text-xs font-semibold bg-slate-900 text-white whitespace-nowrap transition";
        } else {
          b.className = "era-pill px-3 py-1.5 rounded-xl text-xs font-medium bg-slate-100 text-slate-700 hover:bg-slate-200 whitespace-nowrap transition";
        }
      });
      renderTimeline(era);
    });
  });

  // Map Filter Buttons
  const setMapBranchPillActive = (br) => {
    document.querySelectorAll("[data-map-branch]").forEach(b => {
      if (b.getAttribute("data-map-branch") === br) {
        b.className = "map-branch-btn px-3 py-1.5 rounded-xl text-xs font-semibold bg-slate-900 text-white whitespace-nowrap transition";
      } else {
        b.className = "map-branch-btn px-3 py-1.5 rounded-xl text-xs font-medium bg-slate-100 text-slate-700 hover:bg-slate-200 whitespace-nowrap transition";
      }
    });
  };

  document.querySelectorAll("[data-map-branch]").forEach(btn => {
    btn.addEventListener("click", () => {
      const br = btn.getAttribute("data-map-branch");
      setMapBranchPillActive(br);
      initOrUpdateMap(br, { focusRegion: br === "city_focus" ? "city_focus" : "europe" });
    });
  });

  document.getElementById("mapFocusCityBtn")?.addEventListener("click", () => {
    setMapBranchPillActive("city_focus");
    initOrUpdateMap("city_focus", { focusRegion: "city_focus" });
  });

  document.getElementById("mapFocusEuropeBtn")?.addEventListener("click", () => {
    if (currentMapBranch === "city_focus") {
      setMapBranchPillActive("all");
      initOrUpdateMap("all", { focusRegion: "europe" });
    } else {
      initOrUpdateMap(currentMapBranch, { focusRegion: "europe" });
    }
  });

  document.getElementById("mapFocusEastBtn")?.addEventListener("click", () => {
    const eastLoc = (window.MAP_LOCATIONS || []).find(l => l.isDistantEast);
    if (!eastLoc) return;
    if (currentMapBranch !== "all" && currentMapBranch !== eastLoc.branch) {
      initOrUpdateMap("all", { focusRegion: "all" });
    }
    focusMapOnLocation(eastLoc.id);
  });

  document.getElementById("mapFocusOceaniaBtn")?.addEventListener("click", () => {
    const ocLoc = (window.MAP_LOCATIONS || []).find(l => l.isAustralia);
    if (!ocLoc) return;
    if (currentMapBranch !== "all" && currentMapBranch !== ocLoc.branch) {
      initOrUpdateMap("all", { focusRegion: "all" });
    }
    focusMapOnLocation(ocLoc.id);
  });

  document.getElementById("mapToggleRoutes")?.addEventListener("click", (e) => {
    showMigrationRoutes = !showMigrationRoutes;
    e.currentTarget.textContent = showMigrationRoutes ? "✨ Маршрути: УВІМК." : "Маршрути: ВИМК.";
    initOrUpdateMap(currentMapBranch, { focusRegion: "europe" });
  });

  // Archive Gallery Filter Buttons
  document.querySelectorAll("[data-gal-filter]").forEach(btn => {
    btn.addEventListener("click", () => {
      const cat = btn.getAttribute("data-gal-filter");
      document.querySelectorAll("[data-gal-filter]").forEach(b => {
        if (b.getAttribute("data-gal-filter") === cat) {
          b.className = "gal-filter-btn px-3.5 py-1.5 rounded-xl text-xs font-semibold bg-slate-900 text-white whitespace-nowrap transition";
        } else {
          b.className = "gal-filter-btn px-3.5 py-1.5 rounded-xl text-xs font-medium bg-slate-100 text-slate-700 hover:bg-slate-200 whitespace-nowrap transition";
        }
      });
      renderArchiveGallery(cat);
    });
  });

  // Lightbox Controls
  document.getElementById("lightboxCloseBtn")?.addEventListener("click", closeLightbox);
  document.getElementById("lbZoomResetBtn")?.addEventListener("click", () => {
    if (lightboxPanzoom) lightboxPanzoom.reset();
  });
  document.getElementById("lbToggleCaptionBtn")?.addEventListener("click", () => {
    const cap = document.getElementById("lightboxCaption");
    if (cap) cap.classList.toggle("hidden");
  });
  document.getElementById("docLightboxModal")?.addEventListener("click", (e) => {
    if (e.target.id === "docLightboxModal" || e.target.id === "lightboxViewport") {
      closeLightbox();
    }
  });
  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      closeLightbox();
      closePersonSheet();
    }
  });

  window.addEventListener("resize", () => {
    if (currentTab === "tree" && !currentPersonId) {
      fitTreeToFilter(currentBranchFilter, false);
    }
  });

  // Try restoring non-extractable HKDF/AES CryptoKeys from IndexedDB if user previously checked "Remember on this device"
  let isIdleLocked = false;
  try { isIdleLocked = sessionStorage.getItem(IDLE_LOCK_FLAG) === "1"; } catch (e) {}
  const bundle = window.ENCRYPTED_FAMILY_ARCHIVE;
  if (!isIdleLocked && bundle && bundle.salt && bundle.bundleSalt && bundle.ct) {
    const savedKeys = await loadCryptoKeyFromIndexedDB(bundle);
    if (savedKeys) {
      try {
        unlockInProgress = true;
        const ok = await decryptBundleWithKeys(savedKeys.bundleKey, savedKeys.mediaKey, bundle);
        if (ok) {
          completePortalInitialization();
          return;
        }
      } catch (e) {
        await clearStoredCryptoKey();
      }
      unlockInProgress = false;
    }
  }

  setTimeout(() => input?.focus(), 100);
});
