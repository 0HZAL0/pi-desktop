// Always measure and position in physical pixels. A screen can have negative
// desktop coordinates. The model only supplies offsets from its work area.
public static partial class PiWindow {
    [StructLayout(LayoutKind.Sequential)]
    struct Box {
        public int left,top,right,bottom;
        public int Width {get{return right-left;}}
        public int Height {get{return bottom-top;}}
        public object Describe(){return new {x=left,y=top,width=Width,height=Height};}
    }
    [StructLayout(LayoutKind.Sequential,CharSet=CharSet.Unicode)]
    struct MonitorData {
        public int size;
        public Box bounds,work;
        public uint flags;
        [MarshalAs(UnmanagedType.ByValTStr,SizeConst=32)] public string device;
    }
    class Display {
        public IntPtr handle;
        public MonitorData data;
        public bool Primary {get{return (data.flags&1)!=0;}}
        public string Key {
            get{
                Box w=data.work;
                return data.device+"|"+w.left+","+w.top+","+w.right+","+w.bottom;
            }
        }
    }
    delegate bool MonitorVisit(IntPtr monitor,IntPtr dc,IntPtr rect,IntPtr state);
    [DllImport("user32.dll")] static extern bool EnumDisplayMonitors(IntPtr dc,IntPtr clip,MonitorVisit callback,IntPtr state);
    [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern bool GetMonitorInfo(IntPtr h,ref MonitorData info);
    [DllImport("user32.dll")] static extern IntPtr MonitorFromWindow(IntPtr h,uint mode);
    [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h,out Box rect);
    [DllImport("user32.dll")] static extern bool IsZoomed(IntPtr h);
    [DllImport("user32.dll")] static extern uint GetDpiForWindow(IntPtr h);
    [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr h,IntPtr after,int x,int y,int w,int height,uint flags);
    static List<Display> Screens(){
        var list=new List<Display>();
        bool ok=EnumDisplayMonitors(IntPtr.Zero,IntPtr.Zero,delegate(IntPtr h,IntPtr dc,IntPtr rect,IntPtr unused){
            var data=new MonitorData {size=Marshal.SizeOf(typeof(MonitorData))};
            if(!GetMonitorInfo(h,ref data)||data.work.Width<=0||data.work.Height<=0)return false;
            list.Add(new Display{handle=h,data=data});
            return true;
        },IntPtr.Zero);
        if(!ok||list.Count==0)throw new InvalidOperationException("无法读取显示器工作区");
        list.Sort(delegate(Display a,Display b){
            if(a.Primary!=b.Primary)return a.Primary?-1:1;
            int x=a.data.bounds.left.CompareTo(b.data.bounds.left);
            if(x!=0)return x;
            int y=a.data.bounds.top.CompareTo(b.data.bounds.top);
            return y==0?String.CompareOrdinal(a.data.device,b.data.device):y;
        });
        return list;
    }
    static IntPtr PhysicalPixels(){
        var old=SetThreadDpiAwarenessContext(new IntPtr(-4));
        if(old==IntPtr.Zero)throw new InvalidOperationException("无法切换到物理像素坐标");
        return old;
    }
    public static object Displays(){
        ReadyForInput();
        var old=PhysicalPixels();
        try{
            var rows=new List<object>();
            foreach(var screen in Screens()){
                rows.Add(new {display=rows.Count+1,primary=screen.Primary,bounds=screen.data.bounds.Describe(),
                    work=screen.data.work.Describe(),key=screen.Key});
            }
            return new {displays=rows};
        }finally{SetThreadDpiAwarenessContext(old);}
    }
    static Box Bounds(){
        Box b;
        if(!GetWindowRect(hwnd,out b)||b.Width<=0||b.Height<=0)throw new InvalidOperationException("无法核实窗口尺寸");
        return b;
    }
    static object LayoutResult(bool sent,bool verified){
        Check(true);
        ReadyForInput();
        var monitor=MonitorFromWindow(hwnd,2);
        var screens=Screens();
        int index=screens.FindIndex(delegate(Display d){return d.handle==monitor;});
        if(index<0)throw new InvalidOperationException("窗口所属显示器已变化");
        bool minimized=IsIconic(hwnd);
        var layout=new {display=index+1,work=screens[index].data.work.Describe(),bounds=minimized?null:Bounds().Describe(),
            dpi=GetDpiForWindow(hwnd),minimized=minimized,maximized=IsZoomed(hwnd),focused=GetForegroundWindow()==hwnd,verified=verified};
        return new {items=new object[0],layout=layout,dispatched=sent,
            hint=verified?"请用 observe 或新截图核对窗口内容":"软件未确认请求的布局，请核对实际尺寸，不要盲目重试"};
    }
    static object LayoutBlocked(string reason){
        return new {items=new object[0],error=reason,dispatched=false};
    }
    static bool ShowState(string operation){
        int mode=operation=="minimize"?7:operation=="maximize"?3:9;
        Check(true);
        BeforePhysical();
        if(!ShowWindowAsync(hwnd,mode))return false;
        for(int n=0;n<25;n++){
            Thread.Sleep(60);
            ReadyForInput();
            if(mode==7?IsIconic(hwnd):!IsIconic(hwnd)&&(mode==3?IsZoomed(hwnd):!IsZoomed(hwnd)))return true;
        }
        return false;
    }
    static object Arrange(string text,string displayKey){
        refs.Clear();
        expectedFocus=null;
        var parts=(text??"").Split(',');
        if(parts.Length!=6)throw new InvalidOperationException("窗口操作参数无效");
        var op=parts[0];
        int number=int.Parse(parts[1]),x=int.Parse(parts[2]),y=int.Parse(parts[3]),w=int.Parse(parts[4]),height=int.Parse(parts[5]);
        var old=PhysicalPixels();
        try{
            if(op=="info")return LayoutResult(false,true);
            if(Dialog)return LayoutBlocked("请先处理弹窗，再调整主窗口");
            if(IsIconic(hwnd)&&op!="restore")return LayoutBlocked("请先还原窗口");
            if(op=="focus"){FocusWindow();return LayoutResult(true,true);}
            if(op=="minimize"||op=="maximize"||op=="restore")return LayoutResult(true,ShowState(op));
            if(op!="left"&&op!="right"&&op!="top"&&op!="bottom"&&op!="center"&&op!="move"&&op!="resize"&&op!="place")
                return LayoutBlocked("未知窗口操作");
            var screens=Screens();
            var current=MonitorFromWindow(hwnd,2);
            int index=number==0?screens.FindIndex(delegate(Display d){return d.handle==current;}):number-1;
            if(index<0||index>=screens.Count||(number!=0&&screens[index].Key!=displayKey))
                return LayoutBlocked("显示器配置已改变，请重新调用 displays");
            var screen=screens[index];
            var area=screen.data.work;
            int aw=area.Width,ah=area.Height;
            if(op=="place"||op=="resize"){
                if(w<100||height<80||w>aw||height>ah)return LayoutBlocked("窗口尺寸超出工作区");
            }
            if((op=="move"||op=="place")&&(x!=-1||y!=-1)&&(x<0||y<0||x>=aw||y>=ah))
                return LayoutBlocked("窗口起点超出工作区");
            if(op=="place"&&(x<0||y<0||x>aw-w||y>ah-height))return LayoutBlocked("窗口超出工作区");
            if(IsZoomed(hwnd)&&!ShowState("restore"))return LayoutResult(true,false);
            Box b=Bounds();
            if(op!="place"&&op!="resize"){w=Math.Min(aw,b.Width);height=Math.Min(ah,b.Height);}
            if(op=="left"||op=="right"){
                w=op=="left"?aw/2:aw-aw/2;height=ah;x=op=="left"?0:aw/2;y=0;
            }else if(op=="top"||op=="bottom"){
                w=aw;height=op=="top"?ah/2:ah-ah/2;x=0;y=op=="top"?0:ah/2;
            }else if(op=="center"||(op=="move"&&x<0)){
                x=(aw-w)/2;y=(ah-height)/2;
            }else if(op=="resize"){
                x=b.left-area.left;y=b.top-area.top;
            }
            int left=area.left+Math.Max(0,Math.Min(aw-w,x)),top=area.top+Math.Max(0,Math.Min(ah-height,y));
            Check();
            CheckPermission();
            var latest=Screens();
            if(index>=latest.Count||latest[index].Key!=screen.Key)return LayoutResult(false,false);
            BeforePhysical();
            // Keep z-order and activation unchanged. Let the owning UI thread
            // process WM_DPICHANGED and any application minimum size constraints.
            if(!SetWindowPos(hwnd,IntPtr.Zero,left,top,w,height,0x4214))return LayoutResult(true,false);
            // Legacy DPI-virtualized windows can round a physical edge by
            // one pixel on a different monitor, including negative origins.
            int tolerance=op=="move"&&current!=screen.handle?1:0;
            int stable=0;
            Box previous=new Box();
            for(int n=0;n<25;n++){
                Thread.Sleep(60);
                ReadyForInput();
                var actual=Bounds();
                if(Math.Abs(actual.left-left)<=tolerance&&Math.Abs(actual.top-top)<=tolerance&&
                   Math.Abs(actual.right-(left+w))<=tolerance&&Math.Abs(actual.bottom-(top+height))<=tolerance&&
                   MonitorFromWindow(hwnd,2)==screen.handle){
                    if(previous.left!=actual.left||previous.top!=actual.top||previous.right!=actual.right||previous.bottom!=actual.bottom)
                        stable=0;
                    previous=actual;
                    if(++stable>=2)return LayoutResult(true,true);
                }else stable=0;
            }
            return LayoutResult(true,false);
        }finally{SetThreadDpiAwarenessContext(old);}
    }
}
