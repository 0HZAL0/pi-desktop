public static partial class PiWindow {
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
    [DllImport("user32.dll")] static extern short GetAsyncKeyState(int code);
    [DllImport("user32.dll")] static extern IntPtr GetWindow(IntPtr h,int command);
    [DllImport("user32.dll")] static extern uint SendInput(uint count,Input[] keys,int size);
    static AutomationElement expectedFocus;
    static Item observedFocus;
    // Only retain a focus snapshot that was actually in the authorized tree.
    // The focused element of a different foreground app is never described.
    static void RememberFocus(){
        observedFocus=null;
        if(GetForegroundWindow()!=hwnd)return;
        try{
            var element=AutomationElement.FocusedElement;
            if(element!=null&&Under(element,root)&&GetForegroundWindow()==hwnd)
                observedFocus=Describe(element);
        }catch(ElementNotAvailableException){}
    }
    static void CheckObservedFocus(AutomationElement focused){
        var old=observedFocus;
        if(old==null)return;
        if(focused==null||!Automation.Compare(old.node,focused))throw new InvalidOperationException("焦点已离开观察到的控件，未发送输入");
        var current=Describe(focused);
        if(current==null||current.role!=old.role||current.id!=old.id||current.name!=old.name||
           current.state!=old.state||current.value!=old.value)
            throw new InvalidOperationException("控件或内容已变化，未发送输入");
    }
    // An explicit Ctrl+A in a known native editor can use its own text
    // selection provider. Only absence of support allows keyboard fallback.
    static object SelectEditorText(){
        var old=observedFocus;
        if(!AllowTransfer||AdminScope||Dialog||old==null||(old.role!="Edit"&&old.role!="Document"))
            return new {unsupported=true};
        Verify(old);
        var node=old.node;
        var c=node.Current;
        if(!c.IsEnabled||c.IsOffscreen)throw new InvalidOperationException("控件或内容已变化，未发送输入");
        if(c.ProcessId!=owner||
            !System.Text.RegularExpressions.Regex.IsMatch(c.ClassName??"","^(Edit|RichEdit[0-9]*[AW]?(?:D2D)?)$",
                System.Text.RegularExpressions.RegexOptions.IgnoreCase))return new {unsupported=true};
        CheckObservedFocus(node);
        var pattern=Pattern(node,TextPattern.Pattern) as TextPattern;
        if(pattern==null||pattern.SupportedTextSelection==SupportedTextSelection.None)return new {unsupported=true};
        if(GetForegroundWindow()==hwnd)CheckObservedFocus(AutomationElement.FocusedElement);
        var range=pattern.DocumentRange;
        Verify(old);
        BeforeControl();
        range.Select();
        var selection=pattern.GetSelection();
        if(selection.Length!=1||!range.Compare(selection[0]))
            throw new InvalidOperationException("编辑器未确认全选结果，请核对，禁止重放");
        query="";
        return Observe(null,true);
    }
    [StructLayout(LayoutKind.Sequential)] struct Input {
        public uint type;
        public Union packet;
    }
    [StructLayout(LayoutKind.Explicit)] struct Union {
        [FieldOffset(0)] public Keyboard keyboard;
        [FieldOffset(0)] public Mouse mouse;
    }
    [StructLayout(LayoutKind.Sequential)] struct Keyboard {
        public ushort key,scan;
        public uint flags,time;
        public IntPtr extra;
    }
    [StructLayout(LayoutKind.Sequential)] struct Mouse {
        public int x,y;
        public uint data,flags,time;
        public IntPtr extra;
    }
    static Input Key(ushort code,bool up,bool unicode){
        bool extended=!unicode && ((code>=33 && code<=40) || code==45 || code==46);
        return new Input {type=1,packet=new Union {keyboard=new Keyboard {
            key=unicode?(ushort)0:code,scan=unicode?code:(ushort)0,flags=(up?2u:0u)|(unicode?4u:0u)|(extended?1u:0u)}}};
    }
    static void EnsureIdle(){
        foreach(var code in new int[]{1,2,4,16,17,18,27,91,92})
            if(GetAsyncKeyState(code)<0)throw new InvalidOperationException("用户正在使用键鼠，已停止输入");
    }
    static void GuardInput(bool keyboard=false){
        Check();
        if(GetForegroundWindow()!=hwnd)throw new InvalidOperationException("焦点不在目标窗口，已停止输入");
        EnsureIdle();
        var focused=AutomationElement.FocusedElement;
        if(focused==null || focused.Current.IsPassword)throw new InvalidOperationException("无法核实输入焦点或检测到密码框");
        Verify(new Item {node=focused});
        if(keyboard)CheckObservedFocus(focused);
        if(expectedFocus!=null && !Under(focused,expectedFocus))
            throw new InvalidOperationException("焦点已离开指定控件，未发送输入");
        if(GetForegroundWindow()!=hwnd)throw new InvalidOperationException("焦点变化，已停止输入");
    }
    static void Dispatch(List<Input> keys,uint? expectedCopy=null){
        GuardInput(keys.Count>0&&keys[0].type==1);
        if(expectedCopy.HasValue && GetClipboardSequenceNumber()!=expectedCopy.Value)
            throw new InvalidOperationException("剪贴板已变更，未粘贴，请重新复制");
        if(GetForegroundWindow()!=hwnd)throw new InvalidOperationException("焦点变化，已停止输入");
        SendBatch(keys);
    }
    static void SendBatch(List<Input> keys){
        BeforePhysical();
        var batch=keys.ToArray();
        int size=Marshal.SizeOf(typeof(Input));
        int sent=(int)SendInput((uint)batch.Length,batch,size);
        if(sent==batch.Length)return;
        // On a partial send release only keys/buttons that this call pressed.
        // Do not repeat the movement or any of the original keystrokes.
        var release=new List<Input>();
        for(int i=0;i<sent;i++){
            var key=batch[i];
            if(key.type==1){
                var k=key.packet.keyboard;
                if((k.flags&2)==0)release.Add(Key((k.flags&4)!=0?k.scan:k.key,true,(k.flags&4)!=0));
                else if(release.Count>0)release.RemoveAt(release.Count-1);
            }else if(key.packet.mouse.flags==2)release.Add(new Input {packet=new Union {mouse=new Mouse {flags=4}}});
            else if(key.packet.mouse.flags==8)release.Add(new Input {packet=new Union {mouse=new Mouse {flags=16}}});
            else if((key.packet.mouse.flags==4 || key.packet.mouse.flags==16) && release.Count>0)release.RemoveAt(release.Count-1);
        }
        if(release.Count>0){
            release.Reverse();
            SendInput((uint)release.Count,release.ToArray(),size);
        }
        throw new InvalidOperationException("Windows 未确认完整输入");
    }
    static void Shortcut(string codes,uint? expectedCopy=null){
        var keys=new List<Input>();
        var parts=codes.Split('+');
        foreach(var part in parts)keys.Add(Key(ushort.Parse(part),false,false));
        for(int i=parts.Length-1;i>=0;i--)keys.Add(Key(ushort.Parse(parts[i]),true,false));
        Dispatch(keys,expectedCopy);
    }
    // Never serialize clipboard contents. The sequence and owning process are
    // local to this worker, including while a new destination is being bound.
    [DllImport("user32.dll")] static extern uint GetClipboardSequenceNumber();
    [DllImport("user32.dll")] static extern IntPtr GetClipboardOwner();
    [DllImport("user32.dll")] static extern int CountClipboardFormats();
    static uint? copied;
    static void CopySelection(bool cut,string text){
        copied=null;
        uint before=GetClipboardSequenceNumber();
        Shortcut(cut?"17+88":text=="17+45"?"17+45":"17+67");
        for(int n=0;n<40;n++){
            Thread.Sleep(50);
            uint version=GetClipboardSequenceNumber();
            if(version==0 || version==before || CountClipboardFormats()==0)continue;
            int pid;
            var source=GetClipboardOwner();
            if(source==IntPtr.Zero || GetWindowThreadProcessId(source,out pid)==0)continue;
            if(pid!=owner && pid!=hosted)throw new InvalidOperationException("剪贴板来源与授权窗口不符");
            Thread.Sleep(60);
            if(version==GetClipboardSequenceNumber() && GetClipboardOwner()==source){
                copied=version;
                return;
            }
        }
        throw new InvalidOperationException("未能核实复制结果，请检查源选区，勿粘贴原剪贴板");
    }
    static void PasteSelection(bool plain,string text){
        if(!copied.HasValue || copied.Value!=GetClipboardSequenceNumber()){
            copied=null;
            throw new InvalidOperationException("本轮未复制或剪贴板已变更，未粘贴");
        }
        Shortcut(plain?"17+16+86":text=="16+45"?"16+45":"17+86",copied);
    }
    static bool OwnedDialog(IntPtr h){
        int pid;
        var klass=new StringBuilder(80);
        GetClassName(h,klass,klass.Capacity);
        return h!=IntPtr.Zero && GetWindowThreadProcessId(h,out pid)!=0 && pid==owner &&
            GetWindow(h,4)==hwnd && klass.ToString()=="#32770" && IsWindowVisible(h) &&
            IsWindowEnabled(h) && !IsWindowEnabled(hwnd) && GetForegroundWindow()==h;
    }
    [DllImport("user32.dll")] static extern int GetDlgCtrlID(IntPtr h);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern IntPtr SendMessage(IntPtr h,int msg,IntPtr param,string data);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern IntPtr SendMessage(IntPtr h,int msg,IntPtr param,StringBuilder data);
    [DllImport("user32.dll")] static extern bool PostMessage(IntPtr h,int msg,IntPtr w,IntPtr l);
    [DllImport("user32.dll")] static extern bool IsChild(IntPtr parent,IntPtr h);
    static string ReadControl(IntPtr h){
        var result=new StringBuilder(2048);
        SendMessage(h,13,new IntPtr(result.Capacity),result);
        return result.ToString();
    }
    static void FileDialog(bool save,string file){
        IntPtr dialog=IntPtr.Zero;
        for(int n=0;n<50;n++){
            Thread.Sleep(100);
            dialog=GetForegroundWindow();
            if(OwnedDialog(dialog))break;
        }
        if(!OwnedDialog(dialog))throw new InvalidOperationException("未找到目标应用的标准文件对话框");
        IntPtr input=IntPtr.Zero, button=IntPtr.Zero;
        for(int n=0;n<20 && (input==IntPtr.Zero||button==IntPtr.Zero);n++){
            Thread.Sleep(100);
            EnumChildWindows(dialog,delegate(IntPtr h,IntPtr state){
                var klass=new StringBuilder(80);
                GetClassName(h,klass,klass.Capacity);
                if(IsWindowVisible(h)&&klass.ToString()=="Edit"&&(GetDlgCtrlID(h)==1148||GetDlgCtrlID(h)==1001))input=h;
                if(IsWindowVisible(h)&&klass.ToString()=="Button"&&GetDlgCtrlID(h)==1)button=h;
                return true;
            },IntPtr.Zero);
        }
        if(input==IntPtr.Zero||button==IntPtr.Zero||!OwnedDialog(dialog)||!IsChild(dialog,input))
            throw new InvalidOperationException("无法核实文件名输入框和确认按钮");
        var name=ReadControl(button).Replace("&","").ToLowerInvariant();
        if(!(save?(name.StartsWith("保存")||name.StartsWith("save")):(name.StartsWith("打开")||name.StartsWith("open"))))
            throw new InvalidOperationException("文件对话框操作不匹配");
        BeforePhysical();
        SendMessage(input,12,IntPtr.Zero,file);
        Thread.Sleep(180);
        if(!OwnedDialog(dialog)||!IsChild(dialog,input)||!IsChild(dialog,button)||ReadControl(input)!=file||
            !IsWindowEnabled(button)||System.IO.File.Exists(file)==save)
            throw new InvalidOperationException("文件目标已变更，未确认");
        BeforePhysical();
        PostMessage(button,245,IntPtr.Zero,IntPtr.Zero);
        for(int n=0;n<55 && (!IsWindowEnabled(hwnd)||GetForegroundWindow()!=hwnd);n++)Thread.Sleep(100);
        if(!IsWindowEnabled(hwnd)||GetForegroundWindow()!=hwnd)
            throw new InvalidOperationException("文件操作未完成，请检查对话框");
    }
    [DllImport("user32.dll")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr context);
    [DllImport("user32.dll")] static extern IntPtr WindowFromPoint(long point);
    [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr h,int flags);
    [DllImport("user32.dll")] static extern int GetSystemMetrics(int index);
    class ObstructedException : Exception {}
    static Input Move(int x,int y){
        if(GetAncestor(WindowFromPoint(((long)y<<32)|(uint)x),2)!=hwnd)
            throw new ObstructedException();
        return AbsoluteMove(x,y);
    }
    static Input AbsoluteMove(int x,int y){
        int dx=(int)(((x-GetSystemMetrics(76))+0.5)*65536/GetSystemMetrics(78));
        int dy=(int)(((y-GetSystemMetrics(77))+0.5)*65536/GetSystemMetrics(79));
        return new Input {packet=new Union {mouse=new Mouse {x=dx,y=dy,flags=0xC041}}};
    }
    static void FocusWindow(){
        BeforePhysical();
        if(GetForegroundWindow()!=hwnd){
            SetForegroundWindow(hwnd);
            for(int n=0;n<12 && GetForegroundWindow()!=hwnd;n++)Thread.Sleep(60);
        }
        if(GetForegroundWindow()!=hwnd)throw new InvalidOperationException("未能将目标窗口切到前台，未输入");
    }
    static object PointerAction(string text){
        var a=Array.ConvertAll(text.Split(','),int.Parse);
        if(a.Length!=6||GetAsyncKeyState(1)<0||GetAsyncKeyState(2)<0)
            throw new InvalidOperationException("鼠标正在使用");
        var dpi=SetThreadDpiAwarenessContext(new IntPtr(-4));
        try{
            var batch=new List<Input>();
            batch.Add(Move(a[0],a[1]));
            if(a[4]==0){
                batch.Add(new Input {packet=new Union {mouse=new Mouse {flags=2}}});
                for(int i=1;i<=24;i++)batch.Add(Move(a[0]+(a[2]-a[0])*i/24,a[1]+(a[3]-a[1])*i/24));
                batch.Add(new Input {packet=new Union {mouse=new Mouse {flags=4}}});
            }else if(a[4]>=3 && a[4]<=5 && (AdminScope||AllowTransfer)){
                for(int i=0;i<(a[4]==4?2:1);i++){
                    batch.Add(new Input {packet=new Union {mouse=new Mouse {flags=a[4]==5?8u:2u}}});
                    batch.Add(new Input {packet=new Union {mouse=new Mouse {flags=a[4]==5?16u:4u}}});
                }
            }else if((a[4]==1 || a[4]==2) && Math.Abs(a[5])<=12){
                batch.Add(new Input {packet=new Union {mouse=new Mouse {flags=a[4]==1?2048u:4096u,data=unchecked((uint)(120*a[5]))}}});
            }else throw new InvalidOperationException("鼠标操作超出范围");
            Dispatch(batch);
            return new {dispatched=true};
        }catch(ObstructedException){
            // Move builds a batch in memory. Nothing has reached SendInput.
            return new {dispatched=false,obstructed=true};
        }finally{SetThreadDpiAwarenessContext(dpi);}
    }
    static object InputAction(string action,string text){
        refs.Clear();
        FocusWindow();
        if(action=="type_text"){
            var keys=new List<Input>();
            foreach(char ch in text){
                keys.Add(Key(ch,false,true));
                keys.Add(Key(ch,true,true));
            }
            Dispatch(keys);
        }else if(action=="copy" || action=="cut")CopySelection(action=="cut",text);
        else if(action=="paste" || action=="paste_plain")PasteSelection(action=="paste_plain",text);
        else if(action=="hotkey")Shortcut(text);
        else if(action=="open_file"||action=="save_file"){
            bool save=action=="save_file";
            Shortcut(!save?"17+79":String.IsNullOrEmpty(text)?"17+83":"17+16+83");
            if(!String.IsNullOrEmpty(text))FileDialog(save,text);
        }else throw new InvalidOperationException("不支持此输入动作");
        if(action!="hotkey" || text!="17+65")expectedFocus=null;
        Thread.Sleep(600);
        if(GetForegroundWindow()!=hwnd)throw new InvalidOperationException("输入后焦点已离开，请核对结果");
        var label=new StringBuilder(4096);
        GetWindowText(hwnd,label,label.Capacity);
        title=label.ToString();
        Check();
        query="";
        return new {updatedTitle=title,view=Observe(null,true)};
    }
}
