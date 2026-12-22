import QtQuick
import qs.Commons
import qs.Commons as Commons

Rectangle {
  id: root

  property string market: ""
  property string label: ""
  property bool checked: false
  property bool locked: false
  property color accent: Commons.Color.accent
  property string fontFamily: Style.font.family
  property color foreground: Commons.Color.popups.text

  signal toggled()

  implicitHeight: Style.space(32)
  radius: Math.max(2, Style.cornerRadius)
  color: optionMouse.containsMouse && !locked
    ? Style.hoverFillFor(foreground, Commons.Color.accent, Commons.Color.urgent)
    : Style.normalFillFor(foreground, Commons.Color.accent, Commons.Color.urgent)
  border.width: 1
  border.color: checked
    ? Commons.Util.alpha(accent, 0.45)
    : Commons.Util.alpha(foreground, 0.14)

  Behavior on color { ColorAnimation { duration: Style.duration(100) } }

  Row {
    anchors.left: parent.left
    anchors.leftMargin: Style.space(10)
    anchors.verticalCenter: parent.verticalCenter
    spacing: Style.space(8)

    Rectangle {
      anchors.verticalCenter: parent.verticalCenter
      width: Style.space(16)
      height: width
      radius: Math.max(1, Style.cornerRadius / 2)
      color: root.checked ? root.accent : "transparent"
      border.width: 1
      border.color: root.checked
        ? root.accent
        : Commons.Util.alpha(root.foreground, 0.5)

      Text {
        anchors.centerIn: parent
        visible: root.checked
        textFormat: Text.PlainText
        text: "✓"
        color: Commons.Color.popups.background
        font.family: root.fontFamily
        font.pixelSize: Style.font.caption
        font.bold: true
      }
    }

    Text {
      anchors.verticalCenter: parent.verticalCenter
      textFormat: Text.PlainText
      text: root.label
      color: root.foreground
      font.family: root.fontFamily
      font.pixelSize: Style.font.bodySmall
    }
  }

  MouseArea {
    id: optionMouse
    anchors.fill: parent
    hoverEnabled: true
    cursorShape: root.locked ? Qt.ArrowCursor : Qt.PointingHandCursor
    onClicked: if (!root.locked) root.toggled()
  }
}
