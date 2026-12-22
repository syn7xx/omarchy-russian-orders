import QtQuick
import QtQuick.Layouts
import qs.Commons
import qs.Commons as Commons
import qs.Ui

Column {
  id: root

  property var strings: null
  property var markets: []
  property string intervalText: ""
  property string fontFamily: Style.font.family
  property color foreground: Commons.Color.popups.text
  property color dim: foreground

  signal back()
  signal toggleMarket(string market)
  signal cycleInterval()

  width: parent ? parent.width : 0
  spacing: Style.space(10)

  RowLayout {
    width: parent.width
    spacing: Style.space(8)

    Button {
      text: ""
      iconText: "󰁍"
      foreground: root.foreground
      fontFamily: root.fontFamily
      tooltipText: root.strings ? root.strings.t("back") : ""
      onClicked: root.back()
    }

    Text {
      Layout.fillWidth: true
      textFormat: Text.PlainText
      text: root.strings ? root.strings.t("settings") : ""
      color: root.foreground
      font.family: root.fontFamily
      font.pixelSize: Style.font.subtitle
      font.bold: true
    }
  }

  Column {
    width: parent.width
    spacing: Style.space(4)

    Text {
      textFormat: Text.PlainText
      text: root.strings ? root.strings.t("marketsTitle") : ""
      color: root.dim
      font.family: root.fontFamily
      font.pixelSize: Style.font.caption
    }

    Repeater {
      model: root.markets

      delegate: MarketOption {
        required property var modelData
        width: root.width
        market: modelData.id
        label: modelData.label
        checked: modelData.checked
        locked: modelData.locked
        accent: modelData.accent
        fontFamily: root.fontFamily
        foreground: root.foreground
        onToggled: root.toggleMarket(modelData.id)
      }
    }
  }

  Column {
    width: parent.width
    spacing: Style.space(4)

    Text {
      textFormat: Text.PlainText
      text: root.strings ? root.strings.t("autoRefresh") : ""
      color: root.dim
      font.family: root.fontFamily
      font.pixelSize: Style.font.caption
    }

    Button {
      text: root.intervalText
      foreground: root.foreground
      fontFamily: root.fontFamily
      tooltipText: root.strings ? root.strings.t("intervalTooltip") : ""
      onClicked: root.cycleInterval()
    }

    Text {
      textFormat: Text.PlainText
      text: root.strings ? root.strings.t("autoRefreshHint") : ""
      color: root.dim
      font.family: root.fontFamily
      font.pixelSize: Style.font.caption
    }
  }

  Text {
    width: parent.width
    textFormat: Text.PlainText
    text: root.strings ? root.strings.t("settingsHint") : ""
    color: root.dim
    font.family: root.fontFamily
    font.pixelSize: Style.font.caption
    horizontalAlignment: Text.AlignHCenter
  }
}
