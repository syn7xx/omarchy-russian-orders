import QtQuick
import QtQuick.Layouts
import qs.Commons
import qs.Commons as Commons

Rectangle {
  id: root

  property string message: ""
  property string tone: ""
  property string fontFamily: Style.font.family
  property color foreground: Commons.Color.popups.text

  readonly property color toneColor: tone === "error" ? Commons.Color.urgent : Commons.Color.warning

  height: row.implicitHeight + Style.space(12)
  radius: Math.max(2, Style.cornerRadius)
  color: Commons.Util.alpha(toneColor, 0.09)
  border.width: 1
  border.color: Commons.Util.alpha(toneColor, 0.28)

  RowLayout {
    id: row
    anchors.left: parent.left
    anchors.right: parent.right
    anchors.top: parent.top
    anchors.leftMargin: Style.space(10)
    anchors.rightMargin: Style.space(10)
    anchors.topMargin: Style.space(6)
    spacing: Style.space(8)

    Text {
      Layout.alignment: Qt.AlignTop
      textFormat: Text.PlainText
      text: "!"
      color: root.toneColor
      font.family: root.fontFamily
      font.pixelSize: Style.font.bodySmall
      font.bold: true
    }

    Text {
      Layout.fillWidth: true
      textFormat: Text.PlainText
      text: root.message
      color: root.foreground
      font.family: root.fontFamily
      font.pixelSize: Style.font.bodySmall
      wrapMode: Text.Wrap
      maximumLineCount: 3
      elide: Text.ElideRight
    }
  }
}
