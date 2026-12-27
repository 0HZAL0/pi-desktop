using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Windows.Automation;

// Keep the exact UIA element across approval. Never fall back to desktop input,
// coordinates, a newly focused control or a window with a similar title.
public static partial class PiWindow {
    [DllImport("user32.dll")] static extern int GetWindowThreadProcessId(IntPtr h, out int pid);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
    [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
    [DllImport("user32.dll")] static extern bool IsWindowEnabled(IntPtr h);
    [DllImport("user32.dll")] static extern bool ShowWindowAsync(IntPtr h,int command);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetWindowText(IntPtr h,StringBuilder s,int n);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetClassName(IntPtr h,StringBuilder s,int n);
    delegate bool Visit(IntPtr child,IntPtr state);
    [DllImport("user32.dll")] static extern bool EnumChildWindows(IntPtr h,Visit visit,IntPtr state);
    // Windows can display several unrelated packaged apps through one frame host.
    // Bind to the unique CoreWindow child, retaining the frame HWND for UIA and input.
    public static int Hosted(long handle,int host){
        int actual,found=0;
        var frame=new IntPtr(handle);
        if(GetWindowThreadProcessId(frame,out actual)==0 || actual!=host)return 0;
        EnumChildWindows(frame,delegate(IntPtr child,IntPtr state){
            var name=new StringBuilder(128);
            GetClassName(child,name,name.Capacity);
            if(name.ToString()!="Windows.UI.Core.CoreWindow")return true;
            int pid;
            if(GetWindowThreadProcessId(child,out pid)==0 || pid==host)return true;
            if(found!=0 && found!=pid){found=0;return false;}
            found=pid;
            return true;
        },IntPtr.Zero);
        return found;
    }
    static AutomationElement root;
    static IntPtr hwnd;
    static int owner,hosted;
    static string title;
    static Dictionary<string,Item> refs = new Dictionary<string,Item>();
    class Item {
        public AutomationElement node;
        public string name,id,role,value,state;
        public List<string> actions = new List<string>();
        public object click;
        public ValuePattern edit;
        public ScrollPattern scroll;
    }
    static void Check(bool allowMinimized=false) {
        int pid;
        var caption=new StringBuilder(4096);
        GetWindowText(hwnd,caption,caption.Capacity);
        if(GetWindowThreadProcessId(hwnd,out pid)==0 || pid!=owner || !IsWindowVisible(hwnd) ||
           (!allowMinimized && IsIconic(hwnd)) || !IsWindowEnabled(hwnd) || caption.ToString()!=title ||
           (hosted!=0 && Hosted(hwnd.ToInt64(),owner)!=hosted) ||
           !Automation.Compare(root,AutomationElement.FromHandle(hwnd)))
            throw new InvalidOperationException("窗口已关闭、被对话框阻挡或标题已变更，请重新选窗");
    }
    static object Pattern(AutomationElement e, AutomationPattern p) {
        object result;
        return e.TryGetCurrentPattern(p,out result)?result:null;
    }
    static string Clip(string s,int max) {
        return s!=null && s.Length>max?s.Substring(0,max)+"…":s;
    }
    static Item Describe(AutomationElement node) {
        var c=node.Current;
        if(c.IsPassword || (AdminScope && c.ProcessId!=owner))return null;
        var item=new Item {node=node,name=c.Name,id=c.AutomationId,role=c.ControlType.ProgrammaticName.Substring(12)};
        var value=Pattern(node,ValuePattern.Pattern) as ValuePattern;
        if(value!=null)item.value=value.Current.Value;
        else if(c.ControlType==ControlType.Document || c.ControlType==ControlType.Edit) {
            var text=Pattern(node,TextPattern.Pattern) as TextPattern;
            if(text!=null)item.value=text.DocumentRange.GetText(1600);
        }
        if(!c.IsEnabled || c.IsOffscreen)return item;
        if((AllowTransfer || AdminScope) && c.IsKeyboardFocusable && (c.ControlType==ControlType.Edit ||
            c.ControlType==ControlType.Document || c.ControlType==ControlType.ComboBox ||
            c.ControlType==ControlType.List || c.ControlType==ControlType.DataGrid))
            item.actions.Add("focus_control");
        if(AllowTransfer && FileRow(node))item.actions.Add("pick_file");
        if(AllowTransfer && (c.ControlType==ControlType.Document || c.ControlType==ControlType.List ||
            c.ControlType==ControlType.DataGrid || c.ControlType==ControlType.Edit ||
            c.ControlType==ControlType.TreeItem || c.ControlType==ControlType.ListItem))
            item.actions.Add("drop_file");
        if(value!=null && !value.Current.IsReadOnly && (c.ControlType==ControlType.Edit ||
            c.ControlType==ControlType.Document || c.ControlType==ControlType.ComboBox)){
            item.edit=value;
            item.actions.Add("fill");
        }
        item.click=Pattern(node,InvokePattern.Pattern)??Pattern(node,TogglePattern.Pattern)??
            Pattern(node,SelectionItemPattern.Pattern)??Pattern(node,ExpandCollapsePattern.Pattern);
        // Win32 checkboxes may expose both Invoke and Toggle. Keep the action
        // provider unchanged, but always read state from the Toggle provider.
        var toggle=item.click as TogglePattern;
        if(toggle==null && c.ControlType==ControlType.CheckBox)toggle=Pattern(node,TogglePattern.Pattern) as TogglePattern;
        if(toggle!=null)item.state=toggle.Current.ToggleState.ToString();
        if(item.click is SelectionItemPattern)item.state=((SelectionItemPattern)item.click).Current.IsSelected?"selected":"unselected";
        if(item.click is ExpandCollapsePattern)item.state=((ExpandCollapsePattern)item.click).Current.ExpandCollapseState.ToString();
        if(item.click!=null)item.actions.Add("click");
        item.scroll=Pattern(node,ScrollPattern.Pattern) as ScrollPattern;
        if(item.scroll!=null && item.scroll.Current.VerticallyScrollable){
            item.actions.Add("scroll");
            item.state="scroll "+Math.Round(item.scroll.Current.VerticalScrollPercent,1)+"%";
        }
        return item;
    }
    static string query="";
    static object Observe(object point, bool sent,AutomationElement start=null) {
        if(sent)CheckPermission();
        refs.Clear();
        var rows=new List<object>();
        var queue=new Queue<AutomationElement>();
        var walker=TreeWalker.ControlViewWalker;
        queue.Enqueue(start??root);
        int visited=0,chars=0;
        bool incomplete=false;
        while(queue.Count>0 && visited++<500 && rows.Count<100 && chars<10000){
            var e=queue.Dequeue();
            try{
                var item=Describe(e);
                if(item==null)continue;
                for(var child=walker.GetFirstChild(e);child!=null && queue.Count+visited<501;child=walker.GetNextSibling(child))
                    queue.Enqueue(child);
                if(item.actions.Count==0 && String.IsNullOrEmpty(item.name) && String.IsNullOrEmpty(item.value))continue;
                var content=item.role+" "+item.name+" "+item.id+" "+item.value;
                if(query.Length>0 && content.IndexOf(query,StringComparison.OrdinalIgnoreCase)<0)continue;
                var key=item.actions.Count==0?null:Guid.NewGuid().ToString("N").Substring(0,12);
                if(key!=null)refs.Add(key,item);
                chars+=Math.Min(content.Length,1800);
                rows.Add(new { @ref=key,role=item.role,name=Clip(item.name,160),id=Clip(item.id,80),
                    value=Clip(item.value,1500),state=item.state,actions=item.actions });
            }catch(ElementNotAvailableException){incomplete=true;}
        }
        Check();
        ReadyForInput();
        RememberFocus();
        return new { items=rows,truncated=incomplete || queue.Count>0 || visited>=500,dispatched=sent,point=point,
            addressFocused=AddressFocused() };
    }
    static void Verify(Item old) {
        Check();
        if(AdminScope && old.node.Current.ProcessId!=owner)throw new InvalidOperationException("控件归属已变化");
        var walker=TreeWalker.ControlViewWalker;
        var node=old.node;
        for(int n=0;node!=null && n<100;n++){
            if(node.Current.IsPassword)break;
            if(Automation.Compare(node,root))return;
            node=walker.GetParent(node);
        }
        throw new InvalidOperationException("控件已离开授权窗口");
    }
    public static object Run(string action,long handle,int pid,string caption,string key,string text,string search,int childPid) {
        ReadyForInput();
        if(action!="bind" && action!="restore" && (hwnd.ToInt64()!=handle || owner!=pid || caption!=title))
            throw new InvalidOperationException("窗口绑定已变化，请重新观察");
        // A physical event can arrive after the worker's last idle poll. Only
        // this preflight (before consuming any ref or changing focus) is retryable.
        bool keyboard=action=="hotkey" || action=="type_text" || action=="open_file" || action=="save_file" ||
            action=="copy" || action=="cut" || action=="paste" || action=="paste_plain";
        bool direct=action=="click" || action=="fill" || action=="scroll" || action=="tab_switch" || action=="pick_file";
        if((keyboard||action=="focus_control"||direct&&GetForegroundWindow()==hwnd)&&IdleDelay()>0)
            return new {deferred=true,dispatched=false};
        if(action=="bind" || action=="restore" || action=="focus_control" || action=="click" ||
           action=="pointerInput" || action=="pick_file" || action=="drop_file")expectedFocus=null;
        if(action=="bind" || action=="restore"){
            hwnd=new IntPtr(handle);
            owner=pid;
            hosted=childPid;
            if(hosted!=0 && Hosted(handle,pid)!=hosted)throw new InvalidOperationException("应用窗口归属已变化");
            title=caption;
            if(action=="restore"){
                int actual;
                var label=new StringBuilder(4096);
                GetWindowText(hwnd,label,label.Capacity);
                if(GetWindowThreadProcessId(hwnd,out actual)==0 || actual!=owner || label.ToString()!=title ||
                   !IsWindowVisible(hwnd) || !IsWindowEnabled(hwnd))
                    throw new InvalidOperationException("还原前窗口身份已变化");
                if(IsIconic(hwnd)){
                    BeforePhysical();
                    ShowWindowAsync(hwnd,4);
                    for(int i=0;i<25&&IsIconic(hwnd);i++)Thread.Sleep(80);
                    Thread.Sleep(350);
                }
            }
            root=AutomationElement.FromHandle(hwnd);
        }
        Check(action=="window");
        CheckPermission();
        if(action!="tab_switch")browserTabs.Clear();
        if(action=="window"||action=="tabs"||action=="tab_switch"||action=="pick_file"||action=="drop_file"||
           action=="motion"||action=="pointerInput"||action=="focus_control")observedFocus=null;
        if(action=="tabs"||action=="tab_switch"||action=="page")return BrowserTree(action,key,search);
        if(action=="window"&&(AllowTransfer||AdminScope))return Arrange(text,search);
        if(action=="select_editor_text")return SelectEditorText();
        if(action=="pick_file")return PickFile(key);
        if(action=="drop_file")return DropFile(search,key,text);
        if(keyboard)return InputAction(action,text);
        if(action=="focus"){FocusWindow();return new {valid=true};}
        if(action=="surface"&&(AllowTransfer||AdminScope))return SurfaceInfo();
        if(action=="motion")return Motion(text);
        if(action=="pointerInput")return PointerAction(text);
        if(action=="visual"){
            refs.Clear();
            var secret=root.FindFirst(TreeScope.Descendants,new PropertyCondition(AutomationElement.IsPasswordProperty,true));
            if(secret!=null)throw new InvalidOperationException("窗口含密码控件，已停止截图和坐标操作");
            Check();
            if(search=="clicked")expectedFocus=null;
            if(search=="clicked"||search=="snapshot")RememberFocus();
            return new { valid=true };
        }
        if(action=="restore" || action=="bind" || action=="observe"){
            query=search??"";
            return Observe(null,false);
        }
        Item old;
        if(!refs.TryGetValue(key,out old))throw new InvalidOperationException("引用已过期");
        refs.Clear();
        Verify(old);
        var item=Describe(old.node);
        if(item==null || old.role!=item.role || old.id!=item.id || old.name!=item.name ||
           old.value!=item.value || old.state!=item.state || !item.actions.Contains(action))
            throw new InvalidOperationException("控件或内容已变化，操作已取消");
        var rect=item.node.Current.BoundingRectangle;
        object point=null;
        if(!rect.IsEmpty && rect.Width>0 && rect.Height>0)
            point=new {x=rect.X+rect.Width/2,y=rect.Y+rect.Height/2,phase=(action=="scroll"||action=="focus_control")?"move":action};
        Verify(item);
        BeforeControl();
        if(action=="focus_control"){
            FocusWindow();
            Verify(item);
            BeforePhysical();
            item.node.SetFocus();
            Thread.Sleep(90);
            GuardInput();
            if(!Under(AutomationElement.FocusedElement,item.node))
                throw new InvalidOperationException("焦点未落在指定控件，已停止");
            expectedFocus=item.node;
        }
        else if(action=="fill")item.edit.SetValue(text);
        else if(action=="scroll")item.scroll.Scroll(ScrollAmount.NoAmount,text=="up"?ScrollAmount.LargeDecrement:ScrollAmount.LargeIncrement);
        else if(action=="click"){
            if(item.click is InvokePattern)((InvokePattern)item.click).Invoke();
            else if(item.click is TogglePattern)((TogglePattern)item.click).Toggle();
            else if(item.click is SelectionItemPattern)((SelectionItemPattern)item.click).Select();
            else {
                var exp=(ExpandCollapsePattern)item.click;
                if(exp.Current.ExpandCollapseState==ExpandCollapseState.Expanded)exp.Collapse();
                else exp.Expand();
            }
        }else throw new InvalidOperationException("未知操作");
        Thread.Sleep(220);
        Check();
        query="";
        return Observe(point,true);
    }
}
