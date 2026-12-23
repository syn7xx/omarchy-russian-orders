import QtQuick
import QtQuick.Controls
import QtQuick.Layouts
import Quickshell
import Quickshell.Io
import qs.Commons
import qs.Commons as Commons
import qs.Ui

// Active Ozon, Wildberries, Avito and Yandex Market orders in the bar. The Node helper polls
// in a dedicated Chrome profile and writes state.json; the popup renders that state.
BarWidget {
  id: root
  moduleName: "omarchy-russian-orders"

  readonly property string helperPath: String(Qt.resolvedUrl("orders.js")).replace(/^file:\/\//, "")
  readonly property string glyph: "󰏖"
  readonly property string refreshGlyph: "󰑐"
  readonly property string loginGlyph: "󰍂"
  readonly property string settingsGlyph: "󰒓"

  readonly property int defaultIntervalMin: 30
  readonly property int maxIntervalMin: 1440
  readonly property int minutesPerHour: 60
  readonly property int millisecondsPerMinute: 60000
  readonly property int millisecondsPerHour: 3600000
  readonly property int millisecondsPerDay: 86400000
  readonly property var intervalPresets: [15, 30, 60, 120, 360, 0]
  readonly property int pollIntervalMs: 30000
  readonly property int maxOrdersPerMarket: 100
  readonly property int maxOrderIdLength: 120
  readonly property int maxOrderTextLength: 200
  readonly property int maxOrderPriceLength: 40
  readonly property int maxDeadlineLength: 40
  readonly property int maxHttpErrorCodeLength: 40
  readonly property int maxGenericErrorLength: 60

  property var snapshot: ({ orders: [], providers: {}, updatedAt: "", busy: false })
  property var pollCommand: []
  property bool popupOpen: false
  property bool settingsPage: false
  property bool polling: false
  property bool loginRunning: false
  property string loginError: ""

  onPopupOpenChanged: if (!popupOpen) settingsPage = false

  readonly property var supportedMarkets: ["ozon", "wildberries", "avito", "yandex"]
  readonly property var marketLabels: ({
    ozon: "ozon",
    wildberries: "wildberries",
    avito: "avito",
    yandex: "yandex"
  })
  readonly property var marketFullLabels: ({
    ozon: "ozon",
    wildberries: "wildberriesFull",
    avito: "avito",
    yandex: "yandexFull"
  })
  readonly property var marketColors: ({
    ozon: Commons.Color.accent,
    wildberries: Commons.Color.warning,
    avito: "#4aa8ff",
    yandex: "#fc3f1d"
  })
  readonly property var marketUrlPrefixes: ({
    ozon: "https://www.ozon.ru/",
    wildberries: "https://www.wildberries.ru/",
    avito: "https://www.avito.ru/",
    yandex: "https://market.yandex.ru/"
  })
  readonly property var orderUrlPrefixes: {
    var prefixes = []
    for (var market in root.marketUrlPrefixes) prefixes.push(root.marketUrlPrefixes[market])
    return prefixes
  }
  readonly property var providerErrorLabels: ({
    ozon_antibot: "errOzonAntibot",
    ozon_network: "errNetwork",
    wildberries_antibot: "errWbAntibot",
    wildberries_network: "errNetwork",
    avito_antibot: "errAvitoAntibot",
    avito_network: "errNetwork",
    yandex_antibot: "errYandexAntibot",
    yandex_network: "errNetwork",
    "Chrome not found": "errChrome",
    profile_busy: "busy",
    login_busy: "loginBusy"
  })
  readonly property string stateDir: {
    var override = String(Quickshell.env("OMARCHY_ORDERS_DIR") || "").trim().replace(/\/+$/, "")
    if (override) return override
    return Quickshell.env("HOME") + "/.local/state/omarchy/orders"
  }
  readonly property var selectedMarkets: {
    var value = root.setting("markets", root.supportedMarkets)
    var source = typeof value === "string" ? value.split(/[,\s]+/) : (Array.isArray(value) ? value : [])
    var list = []
    for (var i = 0; i < source.length; i++) {
      var id = String(source[i] || "").trim()
      if (root.supportedMarkets.indexOf(id) !== -1 && list.indexOf(id) === -1) list.push(id)
    }
    // Empty selection means all marketplaces, matching "All marketplaces" in the schema.
    return list.length > 0 ? list : root.supportedMarkets.slice()
  }
  readonly property string marketsArg: selectedMarkets.join(",")
  readonly property var marketOptions: {
    var options = []
    for (var i = 0; i < supportedMarkets.length; i++) {
      var id = supportedMarkets[i]
      var checked = root.marketEnabled(id)
      options.push({
        id: id,
        label: root.marketFullName(id),
        checked: checked,
        locked: checked && selectedMarkets.length <= 1,
        accent: root.marketColor(id)
      })
    }
    return options
  }
  readonly property var orderList: {
    var source = snapshot && Array.isArray(snapshot.orders) ? snapshot.orders : []
    var ready = []
    var rest = []
    for (var i = 0; i < source.length; i++) {
      var item = source[i]
      if (!item || !root.marketEnabled(item.market)) continue
      if (item.ready) ready.push(item)
      else rest.push(item)
    }
    ready.sort(function(a, b) {
      var left = root.orderDeadlineMs(a)
      var right = root.orderDeadlineMs(b)
      if (left === right) return 0
      return left < right ? -1 : 1
    })
    return ready.concat(rest)
  }
  readonly property var providerMap: snapshot && snapshot.providers && typeof snapshot.providers === "object" ? snapshot.providers : ({})
  readonly property var loginMarkets: {
    var list = []
    for (var i = 0; i < selectedMarkets.length; i++) {
      var id = selectedMarkets[i]
      var p = root.providerMap[id]
      if (!(p && typeof p === "object" && p.ok === true && p.needLogin !== true)) list.push(id)
    }
    return list
  }
  readonly property string loginMarketsArg: loginMarkets.join(",")
  readonly property string loginMarketsLabel: {
    var names = []
    for (var i = 0; i < loginMarkets.length; i++) names.push(root.marketName(loginMarkets[i]))
    return names.join(" + ")
  }
  readonly property int activeCount: orderList.length
  readonly property int readyCount: {
    var count = 0
    for (var i = 0; i < orderList.length; i++) if (orderList[i] && orderList[i].ready) count++
    return count
  }
  readonly property int intervalMin: {
    var value = Number(root.setting("refreshIntervalMin", root.defaultIntervalMin))
    if (!isFinite(value) || value < 0) return root.defaultIntervalMin
    return Math.min(root.maxIntervalMin, Math.round(value))
  }
  readonly property string summaryLabel: {
    var active = Commons.I18n.formatNumber(root.activeCount)
    var ready = Commons.I18n.formatNumber(root.readyCount)
    if (root.readyCount > 0 && root.activeCount > root.readyCount)
      return formatText(strings.t("summaryActiveReady", "Active: %1 · ready: %2"), [active, ready])
    if (root.readyCount > 0)
      return formatText(strings.t("summaryReady", "Ready for pickup: %1"), [ready])
    if (root.activeCount > 0)
      return formatText(strings.t("summaryActive", "Active: %1"), [active])
    return strings.t("empty")
  }
  readonly property color popupFg: Commons.Color.popups.text
  readonly property color popupDim: Qt.darker(Commons.Color.popups.text, 1.45)
  readonly property string fontFamily: root.bar ? root.bar.fontFamily : Style.font.family
  readonly property string barTooltip: {
    if (readyCount > 0) return formatText(strings.t("tooltipReady", "Orders ready for pickup: %1"), [Commons.I18n.formatNumber(readyCount)])
    if (activeCount > 0) return formatText(strings.t("tooltip", "Active orders: %1"), [Commons.I18n.formatNumber(activeCount)])
    return strings.t("empty")
  }
  readonly property var notices: {
    var list = []
    if (root.loginRunning) list.push({ key: "login", text: strings.t("signingIn"), tone: "warning" })
    else if (root.loginError !== "") list.push({ key: "login-error", text: root.providerErrorLabel(root.loginError), tone: "error" })
    else if (root.snapshot && root.snapshot.busy) list.push({ key: "busy", text: strings.t("busy"), tone: "warning" })
    var providers = root.providerMap
    var ids = root.selectedMarkets
    for (var i = 0; i < ids.length; i++) {
      var id = ids[i]
      var p = providers[id]
      if (!p || typeof p !== "object") continue
      if (p.needLogin) {
        list.push({
          key: id + "-login",
          text: formatText(strings.t("needLogin", "%1: sign in required"), [root.marketName(id)]),
          tone: "warning"
        })
      } else if (p.error) {
        list.push({
          key: id + "-error",
          text: formatText(strings.t("providerError", "%1: %2"), [root.marketName(id), root.providerErrorLabel(p.error)]),
          tone: "error"
        })
      }
    }
    return list
  }

  Commons.Translations { id: strings; directory: Qt.resolvedUrl("i18n") }

  // Substitute %1, %2… without QString::arg(), which warns while catalogs load.
  function formatText(template, values) {
    var text = String(template)
    for (var i = 0; i < values.length; i++) {
      var token = "%" + (i + 1)
      if (text.indexOf(token) === -1) continue
      text = text.split(token).join(String(values[i]))
    }
    return text
  }

  function marketEnabled(market) {
    return root.selectedMarkets.indexOf(market) !== -1
  }

  function marketName(market) {
    var key = root.marketLabels[market]
    return key ? strings.t(key) : String(market || "")
  }

  function marketFullName(market) {
    var key = root.marketFullLabels[market]
    return key ? strings.t(key) : String(market || "")
  }

  function marketColor(market) {
    return root.marketColors[market] || Commons.Color.accent
  }

  function toggleMarket(market) {
    if (!root.bar || typeof root.bar.run !== "function") return
    var current = root.selectedMarkets.slice()
    var idx = current.indexOf(market)
    if (idx === -1) current.push(market)
    else {
      if (current.length <= 1) return
      current.splice(idx, 1)
    }
    var ordered = []
    for (var i = 0; i < root.supportedMarkets.length; i++) {
      if (current.indexOf(root.supportedMarkets[i]) !== -1) ordered.push(root.supportedMarkets[i])
    }
    root.bar.run("omarchy bar set " + root.moduleName + " markets '" + JSON.stringify(ordered) + "' --json")
  }

  function intervalLabel(minutes) {
    var value = Number(minutes) || 0
    if (value <= 0) return strings.t("intervalOff")
    if (value === root.minutesPerHour) return strings.t("intervalHour")
    if (value > root.minutesPerHour) {
      var hours = Math.round(value / root.minutesPerHour * 10) / 10
      return formatText(strings.t("intervalHours", "auto: every %1 h"), [Commons.I18n.formatNumber(hours)])
    }
    return formatText(strings.t("intervalMinutes", "auto: every %1 min"), [Commons.I18n.formatNumber(value)])
  }

  function cycleInterval() {
    var presets = root.intervalPresets
    var current = root.intervalMin
    var index = presets.indexOf(current)
    var next = index === -1
      ? (current < root.minutesPerHour ? root.minutesPerHour : 0)
      : presets[(index + 1) % presets.length]
    if (root.bar && typeof root.bar.run === "function")
      root.bar.run("omarchy bar set " + root.moduleName + " refreshIntervalMin " + next)
  }

  function providerErrorLabel(code) {
    var value = String(code || "")
    var key = root.providerErrorLabels[value]
    if (key) return strings.t(key)
    if (value.indexOf("cdp_timeout_") === 0) return strings.t("errTimeout")
    if (value.indexOf("chrome_") === 0 || value.indexOf("cdp_") === 0) return strings.t("errChromeStart")
    if (value.indexOf("http_") !== -1) return formatText(strings.t("errHttp", "site error: %1"), [value.slice(0, root.maxHttpErrorCodeLength)])
    return formatText(strings.t("errGeneric", "error: %1"), [value.slice(0, root.maxGenericErrorLength)])
  }

  function updatedLabel() {
    if (!snapshot || !snapshot.updatedAt) return strings.t("never")
    var date = new Date(snapshot.updatedAt)
    if (isNaN(date.getTime())) return strings.t("never")
    var locale = Qt.locale(Commons.I18n.formatLocale)
    var now = new Date()
    var sameDay = date.getFullYear() === now.getFullYear()
      && date.getMonth() === now.getMonth()
      && date.getDate() === now.getDate()
    var format = sameDay
      ? "HH:mm"
      : (date.getFullYear() === now.getFullYear() ? "dd.MM HH:mm" : "dd.MM.yyyy HH:mm")
    return formatText(strings.t("updated", "Updated %1"), [locale.toString(date, format)])
  }

  function orderDeadlineMs(order) {
    if (!order || !order.deadlineAt) return Infinity
    var value = Date.parse(String(order.deadlineAt))
    return isFinite(value) ? value : Infinity
  }

  function orderDeadlineLabel(order) {
    if (!order || !order.deadlineAt) return ""
    var deadline = root.orderDeadlineMs(order)
    if (!isFinite(deadline)) return ""
    var diff = deadline - Date.now()
    if (diff <= 0) return strings.t("deadlineExpired", "срок хранения истёк")
    if (diff < root.millisecondsPerHour) return strings.t("deadlineSoon", "осталось меньше часа")
    if (diff < root.millisecondsPerDay) {
      var hours = Math.max(1, Math.round(diff / root.millisecondsPerHour))
      return formatText(strings.t("deadlineHours", "осталось %1 ч"), [Commons.I18n.formatNumber(hours)])
    }
    var days = Math.ceil(diff / root.millisecondsPerDay)
    return formatText(strings.t("deadlineDays", "осталось %1 дн."), [Commons.I18n.formatNumber(days)])
  }

  function orderDeadlineUrgent(order) {
    var deadline = root.orderDeadlineMs(order)
    return isFinite(deadline) && deadline - Date.now() <= root.millisecondsPerDay
  }

  function sanitizeUrl(value, market) {
    var url = String(value || "")
    var prefix = root.marketUrlPrefixes[market]
    return prefix && url.indexOf(prefix) === 0 ? url : ""
  }

  function isAllowedOrderUrl(value) {
    var url = String(value || "")
    for (var i = 0; i < root.orderUrlPrefixes.length; i++) {
      if (url.indexOf(root.orderUrlPrefixes[i]) === 0) return true
    }
    return false
  }

  function sanitizeOrders(value) {
    if (!Array.isArray(value)) return []
    var clean = []
    var counts = {}
    for (var i = 0; i < value.length; i++) {
      var item = value[i]
      if (!item || typeof item !== "object") continue
      if (root.supportedMarkets.indexOf(item.market) === -1) continue
      counts[item.market] = (counts[item.market] || 0) + 1
      if (counts[item.market] > root.maxOrdersPerMarket) continue
      clean.push({
        market: item.market,
        id: String(item.id || "").slice(0, root.maxOrderIdLength),
        title: String(item.title || "").slice(0, root.maxOrderTextLength),
        status: String(item.status || "").slice(0, root.maxOrderTextLength),
        detail: String(item.detail || "").slice(0, root.maxOrderTextLength),
        price: String(item.price || "").slice(0, root.maxOrderPriceLength),
        url: root.sanitizeUrl(item.url, item.market),
        ready: item.ready === true,
        deadlineAt: String(item.deadlineAt || "").slice(0, root.maxDeadlineLength)
      })
    }
    return clean
  }

  function applyState(raw) {
    if (!raw || String(raw).trim() === "") return
    try {
      var parsed = JSON.parse(String(raw))
      if (!parsed || typeof parsed !== "object") return
      var incoming = typeof parsed.updatedAt === "string" ? parsed.updatedAt : ""
      var current = root.snapshot && root.snapshot.updatedAt ? String(root.snapshot.updatedAt) : ""
      var incomingTime = Date.parse(incoming)
      var currentTime = Date.parse(current)
      if (isFinite(incomingTime) && isFinite(currentTime) && incomingTime < currentTime) return
      root.snapshot = {
        updatedAt: incoming,
        busy: parsed.busy === true,
        orders: root.sanitizeOrders(parsed.orders),
        providers: parsed.providers && typeof parsed.providers === "object" ? parsed.providers : ({})
      }
    } catch (e) {}
  }

  function close() { popupOpen = false }
  function openSettings() { settingsPage = true }
  function closeSettings() { settingsPage = false }

  // force is used for explicit actions (button, right-click, closing sign-in).
  // Automatic polls still pass the interval so the helper can double-check it.
  function refresh(force) {
    if (pollProcess.running || loginProcess.running) return
    root.loginError = ""
    var args = [
      "node", root.helperPath, "poll",
      "--markets", root.marketsArg,
      "--interval", String(root.intervalMin)
    ]
    if (force === true) args.push("--force")
    root.pollCommand = args
    pollProcess.running = true
  }

  function startLogin() {
    if (loginProcess.running || pollProcess.running || root.loginMarkets.length === 0) return
    root.loginError = ""
    root.popupOpen = false
    loginProcess.running = true
  }

  // The timer only checks whether state.updatedAt is old enough. Restarts keep
  // that timestamp, so they never trigger an early poll.
  function maybePoll() {
    if (root.bar === null || root.intervalMin <= 0 || root.polling || root.loginRunning) return
    var intervalMs = root.intervalMin * root.millisecondsPerMinute
    var updated = root.snapshot && root.snapshot.updatedAt ? new Date(root.snapshot.updatedAt).getTime() : NaN
    var elapsed = isFinite(updated) ? Date.now() - updated : Infinity
    if (elapsed < 0) elapsed = 0
    if (elapsed < intervalMs) return
    root.refresh(false)
  }

  function openOrder(url) {
    if (!root.isAllowedOrderUrl(url)) return
    Quickshell.execDetached(["xdg-open", url])
  }

  FileView {
    id: stateFile
    path: root.stateDir + "/state.json"
    watchChanges: true
    atomicWrites: true
    printErrors: false
    onFileChanged: reload()
    onLoaded: root.applyState(text())
  }

  Process {
    id: pollProcess
    running: false
    command: root.pollCommand
    onRunningChanged: root.polling = running
    onExited: root.polling = false
    stdout: StdioCollector {
      waitForEnd: true
      onStreamFinished: if (text.trim() !== "") root.applyState(text)
    }
    stderr: StdioCollector {
      waitForEnd: true
      onStreamFinished: if (text.trim() !== "") console.warn("orders:", text.trim())
    }
  }

  Process {
    id: loginProcess
    running: false
    command: ["node", root.helperPath, "login", "--markets", root.loginMarketsArg]
    onRunningChanged: root.loginRunning = running
    onExited: root.loginRunning = false
    stdout: StdioCollector {
      waitForEnd: true
      onStreamFinished: {
        var closed = false
        try {
          var result = JSON.parse(text.trim())
          closed = Boolean(result && result.closed === true)
          if (result && result.busy) root.loginError = "login_busy"
          else if (result && result.error) root.loginError = String(result.error)
        } catch (e) {}
        // Only a closed sign-in window refreshes immediately; a busy/skipped
        // helper result must not force an early poll.
        if (closed) Qt.callLater(function() { root.refresh(true) })
      }
    }
    stderr: StdioCollector {
      waitForEnd: true
      onStreamFinished: if (text.trim() !== "") console.warn("orders:", text.trim())
    }
  }

  Timer {
    interval: root.pollIntervalMs
    running: root.bar !== null && root.intervalMin > 0 && !root.loginRunning && !root.polling
    repeat: true
    triggeredOnStart: false
    onTriggered: root.maybePoll()
  }

  implicitWidth: button.implicitWidth
  implicitHeight: button.implicitHeight

  WidgetButton {
    id: button
    anchors.fill: parent
    bar: root.bar
    text: root.activeCount > 0 ? root.glyph + " " + root.activeCount : root.glyph
    active: root.readyCount > 0
    tooltipText: root.barTooltip
    onPressed: function(mouseButton) {
      if (mouseButton === Qt.RightButton) root.refresh(true)
      else root.popupOpen = !root.popupOpen
    }
  }

  PopupCard {
    id: popup
    anchorItem: root
    bar: root.bar
    owner: root
    open: root.popupOpen
    contentWidth: popup.fittedContentWidth(Style.space(400))
    contentHeight: popup.fittedContentHeight(root.settingsPage ? settingsView.implicitHeight : column.implicitHeight, Style.space(520))

    Column {
      id: column
      visible: !root.settingsPage
      width: parent.width
      spacing: Style.space(10)

      RowLayout {
        width: parent.width
        spacing: Style.space(8)

        Column {
          Layout.fillWidth: true
          spacing: Style.space(2)

          Text {
            textFormat: Text.PlainText
            text: strings.t("title")
            color: root.popupFg
            font.family: root.fontFamily
            font.pixelSize: Style.font.subtitle
            font.bold: true
          }

          Text {
            textFormat: Text.PlainText
            text: root.summaryLabel
            color: root.readyCount > 0 ? Commons.Color.urgent : root.popupDim
            font.family: root.fontFamily
            font.pixelSize: Style.font.caption
            elide: Text.ElideRight
            width: parent.width
          }
        }

        Text {
          Layout.alignment: Qt.AlignVCenter
          textFormat: Text.PlainText
          text: root.polling ? strings.t("refreshing") : root.updatedLabel()
          color: root.polling ? Commons.Color.accent : root.popupDim
          font.family: root.fontFamily
          font.pixelSize: Style.font.caption
          elide: Text.ElideRight
          horizontalAlignment: Text.AlignRight
        }

        Button {
          text: ""
          iconText: root.settingsGlyph
          foreground: root.popupFg
          fontFamily: root.fontFamily
          tooltipText: strings.t("settings")
          onClicked: root.openSettings()
        }
      }

      Repeater {
        model: root.notices

        delegate: NoticeBanner {
          required property var modelData
          width: column.width
          message: modelData && modelData.text ? modelData.text : ""
          tone: modelData && modelData.tone ? modelData.tone : ""
          fontFamily: root.fontFamily
          foreground: root.popupFg
        }
      }

      Flickable {
        visible: root.orderList.length > 0
        width: parent.width
        height: Math.min(orderColumn.implicitHeight, Style.space(240))
        contentWidth: width
        contentHeight: orderColumn.implicitHeight
        clip: true
        boundsBehavior: Flickable.StopAtBounds
        interactive: contentHeight > height

        ScrollBar.vertical: ScrollBar { policy: ScrollBar.AsNeeded }

        Column {
          id: orderColumn
          width: parent.width
          spacing: Style.space(6)

          Repeater {
            model: root.orderList

            delegate: OrderCard {
              required property var modelData
              width: orderColumn.width
              order: modelData
              marketLabel: root.marketName(modelData.market)
              marketAccent: root.marketColor(modelData.market)
              readyLabel: strings.t("readyBadge")
              deadlineLabel: root.orderDeadlineLabel(modelData)
              deadlineUrgent: root.orderDeadlineUrgent(modelData)
              foreground: root.popupFg
              dim: root.popupDim
              fontFamily: root.fontFamily
              onOpened: root.openOrder(modelData.url)
            }
          }
        }
      }

      Text {
        textFormat: Text.PlainText
        visible: root.orderList.length === 0 && root.notices.length === 0 && !root.polling
        text: strings.t("empty")
        color: root.popupDim
        font.family: root.fontFamily
        font.pixelSize: Style.font.bodySmall
        width: parent.width
        horizontalAlignment: Text.AlignHCenter
      }

      Row {
        anchors.horizontalCenter: parent.horizontalCenter
        spacing: Style.space(6)

        Button {
          text: root.polling ? strings.t("refreshing") : strings.t("refresh")
          iconText: root.refreshGlyph
          foreground: root.popupFg
          fontFamily: root.fontFamily
          enabled: !root.polling && !root.loginRunning
          opacity: enabled ? 1 : 0.5
          onClicked: root.refresh(true)
        }

        Button {
          visible: root.loginMarkets.length > 0
          text: root.loginRunning ? strings.t("signingIn") : strings.t("login")
          iconText: root.loginGlyph
          foreground: root.popupFg
          fontFamily: root.fontFamily
          tooltipText: formatText(strings.t("loginHint", "Sign in to: %1"), [root.loginMarketsLabel])
          enabled: !root.loginRunning && !root.polling
          opacity: enabled ? 1 : 0.5
          onClicked: root.startLogin()
        }
      }
    }

    SettingsPage {
      id: settingsView
      visible: root.settingsPage
      strings: strings
      markets: root.marketOptions
      intervalText: root.intervalLabel(root.intervalMin)
      fontFamily: root.fontFamily
      foreground: root.popupFg
      dim: root.popupDim
      onBack: root.closeSettings()
      onToggleMarket: function(market) { root.toggleMarket(market) }
      onCycleInterval: root.cycleInterval()
    }
  }
}
