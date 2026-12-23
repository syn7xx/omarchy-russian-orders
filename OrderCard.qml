import QtQuick
import QtQuick.Layouts
import qs.Commons
import qs.Commons as Commons

Rectangle {
  id: root

  property var order: null
  property string marketLabel: ""
  property color marketAccent: Commons.Color.accent
  property string readyLabel: ""
  property string deadlineLabel: ""
  property bool deadlineUrgent: false
  property color foreground: Commons.Color.popups.text
  property color dim: foreground
  property string fontFamily: Style.font.family

  signal opened()

  readonly property bool ready: Boolean(order && order.ready)
  readonly property color accent: ready ? Commons.Color.urgent : marketAccent
  readonly property color baseFill: ready
    ? Commons.Util.alpha(Commons.Color.urgent, 0.08)
    : Style.normalFillFor(foreground, Commons.Color.accent, Commons.Color.urgent)
  readonly property color hoverFill: ready
    ? Commons.Util.alpha(Commons.Color.urgent, 0.14)
    : Style.hoverFillFor(foreground, Commons.Color.accent, Commons.Color.urgent)

  height: cardContent.implicitHeight + Style.space(20)
  radius: Math.max(2, Style.cornerRadius)
  color: orderMouse.containsMouse ? hoverFill : baseFill
  border.width: 1
  border.color: orderMouse.containsMouse
    ? Commons.Util.alpha(accent, 0.55)
    : ready
      ? Commons.Util.alpha(Commons.Color.urgent, 0.35)
      : Commons.Util.alpha(foreground, 0.08)

  Rectangle {
    width: Style.space(3)
    anchors.left: parent.left
    anchors.leftMargin: Style.space(9)
    anchors.top: parent.top
    anchors.topMargin: Style.space(10)
    anchors.bottom: parent.bottom
    anchors.bottomMargin: Style.space(10)
    radius: width / 2
    color: root.accent
  }

  Row {
    id: cardContent
    anchors.left: parent.left
    anchors.right: parent.right
    anchors.top: parent.top
    anchors.leftMargin: Style.space(20)
    anchors.rightMargin: Style.space(10)
    anchors.topMargin: Style.space(10)
    spacing: Style.space(8)

    Column {
      width: parent.width
      spacing: Style.space(4)

      RowLayout {
        width: parent.width
        spacing: Style.space(8)

        Rectangle {
          implicitWidth: marketText.implicitWidth + Style.space(12)
          implicitHeight: marketText.implicitHeight + Style.space(4)
          radius: Math.max(2, Style.cornerRadius / 2)
          color: Commons.Util.alpha(root.marketAccent, 0.16)
          border.width: 1
          border.color: Commons.Util.alpha(root.marketAccent, 0.32)
          Layout.alignment: Qt.AlignVCenter

          Text {
            id: marketText
            anchors.centerIn: parent
            textFormat: Text.PlainText
            text: root.marketLabel
            color: root.marketAccent
            font.family: root.fontFamily
            font.pixelSize: Style.font.caption
            font.bold: true
          }
        }

        Text {
          Layout.fillWidth: true
          textFormat: Text.PlainText
          text: root.order ? root.order.title : ""
          color: root.foreground
          font.family: root.fontFamily
          font.pixelSize: Style.font.body
          font.bold: true
          elide: Text.ElideRight
        }

        Text {
          visible: Boolean(root.order && root.order.price)
          Layout.alignment: Qt.AlignVCenter
          textFormat: Text.PlainText
          text: root.order && root.order.price ? root.order.price : ""
          color: root.foreground
          font.family: root.fontFamily
          font.pixelSize: Style.font.bodySmall
          font.bold: true
        }
      }

      RowLayout {
        width: parent.width
        spacing: Style.space(6)

        Rectangle {
          Layout.preferredWidth: Style.space(6)
          Layout.preferredHeight: Style.space(6)
          Layout.maximumWidth: Style.space(6)
          Layout.maximumHeight: Style.space(6)
          Layout.alignment: Qt.AlignVCenter
          radius: width / 2
          color: root.accent
        }

        Text {
          Layout.fillWidth: true
          textFormat: Text.PlainText
          text: root.order ? root.order.status : ""
          color: root.ready ? Commons.Color.urgent : root.foreground
          font.family: root.fontFamily
          font.pixelSize: Style.font.bodySmall
          font.bold: true
          elide: Text.ElideRight
        }

        Text {
          visible: root.deadlineLabel !== ""
          Layout.alignment: Qt.AlignVCenter
          textFormat: Text.PlainText
          text: root.deadlineLabel
          color: root.deadlineUrgent ? Commons.Color.urgent : root.dim
          font.family: root.fontFamily
          font.pixelSize: Style.font.caption
          font.bold: root.deadlineUrgent
          elide: Text.ElideRight
        }

        Rectangle {
          visible: root.ready
          Layout.alignment: Qt.AlignVCenter
          implicitWidth: readyText.implicitWidth + Style.space(12)
          implicitHeight: readyText.implicitHeight + Style.space(4)
          radius: Math.max(2, Style.cornerRadius / 2)
          color: Commons.Util.alpha(Commons.Color.urgent, 0.16)
          border.width: 1
          border.color: Commons.Util.alpha(Commons.Color.urgent, 0.35)

          Text {
            id: readyText
            anchors.centerIn: parent
            textFormat: Text.PlainText
            text: root.readyLabel
            color: Commons.Color.urgent
            font.family: root.fontFamily
            font.pixelSize: Style.font.caption
            font.bold: true
          }
        }
      }

      Text {
        visible: Boolean(root.order && root.order.detail)
        textFormat: Text.PlainText
        text: root.order && root.order.detail ? root.order.detail : ""
        color: root.dim
        font.family: root.fontFamily
        font.pixelSize: Style.font.caption
        width: parent.width
        wrapMode: Text.Wrap
        maximumLineCount: 2
        elide: Text.ElideRight
      }
    }
  }

  MouseArea {
    id: orderMouse
    anchors.fill: parent
    hoverEnabled: true
    cursorShape: root.order && root.order.url ? Qt.PointingHandCursor : Qt.ArrowCursor
    onClicked: root.opened()
  }
}
