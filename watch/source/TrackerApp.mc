import Toybox.Application;
import Toybox.Lang;
import Toybox.WatchUi;

//! Lists today's training and the routes that were sent, and hands the chosen one to the running app of the watch.
class TrackerApp extends Application.AppBase {
    private var _flow as Flow?;

    function initialize() {
        AppBase.initialize();
    }

    function getInitialView() as [WatchUi.Views] or [WatchUi.Views, WatchUi.InputDelegates] {
        var screen = new MessageView();
        var flow = new Flow(screen);
        _flow = flow;
        flow.start();
        return [screen, new MessageDelegate(flow)];
    }

    function onStop(state as Dictionary?) as Void {
        var flow = _flow;
        if (flow != null) {
            flow.stop();
        }
    }
}
