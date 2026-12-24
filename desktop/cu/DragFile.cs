public static partial class PiWindow {
    public static bool AllowTransfer;
    sealed class DragSource {
        public IntPtr handle;
        public int pid,child;
        public string caption,name,id,token;
        public AutomationElement window,node;
        public System.Windows.Rect bounds;
    }
    static DragSource pendingFile;

    static bool FileRow(AutomationElement node){
        var c=node.Current;
        return (c.ControlType==ControlType.ListItem || c.ControlType==ControlType.DataItem) &&
            !String.IsNullOrWhiteSpace(c.Name) && c.Name.Length<=260 &&
            Pattern(node,SelectionItemPattern.Pattern)!=null;
    }
    static bool Under(AutomationElement node,AutomationElement parent){
        for(int depth=0;node!=null && depth<100;depth++){
            if(node.Current.IsPassword)return false;
            if(Automation.Compare(node,parent))return true;
            node=TreeWalker.RawViewWalker.GetParent(node);
        }
        return false;
    }
    static bool SingleSelection(SelectionItemPattern selection,AutomationElement item){
        if(!selection.Current.IsSelected)return false;
        var container=selection.Current.SelectionContainer;
        if(container==null)return false;
        var list=Pattern(container,SelectionPattern.Pattern) as SelectionPattern;
        if(list==null)return false;
        var selected=list.Current.GetSelection();
        return selected.Length==1 && Automation.Compare(selected[0],item);
    }
    // Do not hold a physical mouse button between model calls. Keep the actual
    // UIA element and owner in this STA, not an untrusted path or screen point.
    static object PickFile(string key){
        pendingFile=null;
        Item item;
        if(!AllowTransfer || !refs.TryGetValue(key,out item) || !item.actions.Contains("pick_file"))
            throw new InvalidOperationException("请选择刚观察到的文件项");
        refs.Clear();
        FocusWindow();
        Verify(item);
        if(!FileRow(item.node) || item.node.Current.Name!=item.name || item.node.Current.AutomationId!=item.id)
            throw new InvalidOperationException("文件项已变化，请重新观察");
        var selection=(SelectionItemPattern)Pattern(item.node,SelectionItemPattern.Pattern);
        if(!SingleSelection(selection,item.node)){
            ReadyForInput();
            selection.Select();
        }
        Thread.Sleep(180);
        Verify(item);
        var current=item.node.Current;
        if(current.IsOffscreen || !current.IsEnabled || current.Name!=item.name || current.AutomationId!=item.id ||
            !SingleSelection(selection,item.node) || current.BoundingRectangle.IsEmpty)
            throw new InvalidOperationException("无法核实唯一选中的文件");
        pendingFile=new DragSource {handle=hwnd,pid=owner,child=hosted,caption=title,window=root,node=item.node,
            bounds=current.BoundingRectangle,id=item.id,name=item.name,token=Guid.NewGuid().ToString("N")};
        return new {sourceRef=pendingFile.token,file=item.name,items=new object[0]};
    }
    static void CheckSource(DragSource src){
        int pid;
        var caption=new StringBuilder(4096);
        GetWindowText(src.handle,caption,caption.Capacity);
        if(src.handle==hwnd || GetWindowThreadProcessId(src.handle,out pid)==0 || pid!=src.pid ||
            !IsWindowVisible(src.handle) || !IsWindowEnabled(src.handle) || IsIconic(src.handle) ||
            caption.ToString()!=src.caption || (src.child!=0 && Hosted(src.handle.ToInt64(),pid)!=src.child) ||
            !Automation.Compare(src.window,AutomationElement.FromHandle(src.handle)) || !Under(src.node,src.window))
            throw new InvalidOperationException("拖放源窗口已变更或不可用");
        var current=src.node.Current;
        var selection=Pattern(src.node,SelectionItemPattern.Pattern) as SelectionItemPattern;
        if(current.IsOffscreen || !current.IsEnabled || current.IsPassword || current.Name!=src.name ||
            current.AutomationId!=src.id || current.BoundingRectangle!=src.bounds ||
            selection==null || !SingleSelection(selection,src.node))
            throw new InvalidOperationException("文件名、位置或选区已变化，未拖放");
    }
    static IntPtr TopAt(int x,int y){
        return GetAncestor(WindowFromPoint(((long)y<<32)|(uint)x),2);
    }
    static bool IsNestedRow(AutomationElement hit,AutomationElement target){
        if(target==null)return false;
        var kind=target.Current.ControlType;
        if(kind!=ControlType.List && kind!=ControlType.DataGrid)return false;
        for(int i=0;hit!=null && i<100 && !Automation.Compare(hit,target);i++){
            var control=hit.Current.ControlType;
            if(control==ControlType.ListItem || control==ControlType.DataItem ||
               control==ControlType.Header || control==ControlType.ScrollBar)return true;
            hit=TreeWalker.RawViewWalker.GetParent(hit);
        }
        return false;
    }
    static object DropFile(string token,string destination,string xy){
        var src=pendingFile;
        if(!AllowTransfer || src==null || src.token!=token || src.handle==hwnd)
            throw new InvalidOperationException("文件引用已失效或尚未切到另一个窗口");
        pendingFile=null;
        var dpi=SetThreadDpiAwarenessContext(new IntPtr(-4));
        try{
            CheckSource(src);
            int x,y;
            AutomationElement target=null;
            if(!String.IsNullOrEmpty(destination)){
                Item item;
                if(!refs.TryGetValue(destination,out item) || !item.actions.Contains("drop_file"))
                    throw new InvalidOperationException("放置控件引用已过期");
                Verify(item);
                target=item.node;
                var c=target.Current;
                if(c.Name!=item.name || c.AutomationId!=item.id || !c.IsEnabled || c.IsOffscreen || c.BoundingRectangle.IsEmpty)
                    throw new InvalidOperationException("目标区域已变更");
                x=(int)(c.BoundingRectangle.Left+c.BoundingRectangle.Width/2);
                y=(int)(c.BoundingRectangle.Top+c.BoundingRectangle.Height/2);
            }else{
                var parts=xy.Split(',');
                if(parts.Length!=2)throw new InvalidOperationException("缺少落点");
                x=int.Parse(parts[0]);y=int.Parse(parts[1]);
            }
            refs.Clear();
            // Activate the source before testing the final hit targets. Never
            // drag into an obscuring window or attempt an Alt+Tab mid-gesture.
            if(GetForegroundWindow()!=src.handle){
                ReadyForInput();
                SetForegroundWindow(src.handle);
                for(int i=0;i<12 && GetForegroundWindow()!=src.handle;i++)Thread.Sleep(60);
            }
            Check();
            CheckSource(src);
            System.Windows.Point start;
            if(!src.node.TryGetClickablePoint(out start) || !src.bounds.Contains(start))
                throw new InvalidOperationException("无法核实文件起点");
            int sx=(int)Math.Round(start.X),sy=(int)Math.Round(start.Y);
            var end=AutomationElement.FromPoint(new System.Windows.Point(x,y));
            if(!Under(AutomationElement.FromPoint(new System.Windows.Point(sx,sy)),src.node) ||
                !Under(end,target??root) || (target!=null && !Under(end,root)))
                throw new InvalidOperationException("拖放起点或落点被遮挡，请将两个窗口并排");
            if(IsNestedRow(end,target))
                throw new InvalidOperationException("列表中心有其他项目，请明确选择目标项或使用截图中的空白位置");
            var batch=new List<Input>();
            batch.Add(AbsoluteMove(sx,sy));
            batch.Add(Key(17,false,false));
            batch.Add(new Input {packet=new Union {mouse=new Mouse {flags=2}}});
            for(int n=1;n<=48;n++)batch.Add(AbsoluteMove(sx+(x-sx)*n/48,sy+(y-sy)*n/48));
            batch.Add(new Input {packet=new Union {mouse=new Mouse {flags=4}}});
            batch.Add(Key(17,true,false));
            CheckSource(src);
            Check();
            if(GetForegroundWindow()!=src.handle || TopAt(sx,sy)!=src.handle || TopAt(x,y)!=hwnd ||
                (Math.Abs(sx-x)<8 && Math.Abs(sy-y)<8))
                throw new InvalidOperationException("请将源文件和目标区域同时露出，未派发拖放");
            EnsureIdle();
            SendBatch(batch);
            Thread.Sleep(650);
            // Drops can open documents or modal prompts. Return no stale
            // controls and let the model re-observe rather than repeat a drop.
            return new {dispatched=true,items=new object[0],point=new {x=x,y=y,phase="up"}};
        }finally{SetThreadDpiAwarenessContext(dpi);}
    }
}
